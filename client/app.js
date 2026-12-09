// Part 3 of 3

  // Render a small, safe subset of Markdown without injecting raw HTML.
  // This keeps assistant formatting readable while treating model output as untrusted text.
  const renderInlineMarkdown = (text, parent) => {
    const tokenPattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
    let last = 0;
    let match;

    while ((match = tokenPattern.exec(text))) {
      if (match.index > last) {
        parent.append(document.createTextNode(text.slice(last, match.index)));
      }

      const token = match[0];
      let node = null;

      if (token.startsWith("**") || token.startsWith("__")) {
        node = document.createElement("strong");
        node.textContent = token.slice(2, -2);
      } else if (token.startsWith("`")) {
        node = document.createElement("code");
        node.textContent = token.slice(1, -1);
      } else if (token.startsWith("*") || token.startsWith("_")) {
        node = document.createElement("em");
        node.textContent = token.slice(1, -1);
      } else {
        const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (linkMatch) {
          try {
            const url = new URL(linkMatch[2]);
            if (url.protocol === "http:" || url.protocol === "https:") {
              node = document.createElement("a");
              node.href = url.href;
              node.target = "_blank";
              node.rel = "noopener noreferrer";
              node.textContent = linkMatch[1];
            }
          } catch {}
        }
      }

      parent.append(node || document.createTextNode(token));
      last = tokenPattern.lastIndex;
    }

    if (last < text.length) {
      parent.append(document.createTextNode(text.slice(last)));
    }
  };

  const renderMarkdown = (value) => {
    const fragment = document.createDocumentFragment();
    const lines = String(value ?? "").replace(/\r\n?/g, "\n").split("\n");
    let paragraph = [];
    let list = null;
    let listType = null;

    const flushParagraph = () => {
      if (!paragraph.length) return;
      const p = document.createElement("p");
      renderInlineMarkdown(paragraph.join(" "), p);
      fragment.append(p);
      paragraph = [];
    };

    const closeList = () => {
      if (list) fragment.append(list);
      list = null;
      listType = null;
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (!line) {
        flushParagraph();
        closeList();
        continue;
      }

      const heading = line.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        flushParagraph();
        closeList();
        const h = document.createElement(`h${heading[1].length + 1}`);
        renderInlineMarkdown(heading[2], h);
        fragment.append(h);
        continue;
      }

      const bullet = line.match(/^[-*•]\s+(.+)$/);
      const numbered = line.match(/^\d+[.)]\s+(.+)$/);
      if (bullet || numbered) {
        flushParagraph();
        const nextType = bullet ? "ul" : "ol";
        if (!list || listType !== nextType) {
          closeList();
          list = document.createElement(nextType);
          listType = nextType;
        }
        const li = document.createElement("li");
        renderInlineMarkdown((bullet || numbered)[1], li);
        list.append(li);
        continue;
      }

      closeList();
      paragraph.push(line);
    }

    flushParagraph();
    closeList();
    return fragment;
  };

  const addMessage = (value, role, sources = [], extra = "") => {
    const bubble = document.createElement("div");
    bubble.className = `chat-message ${role}${extra ? ` ${extra}` : ""}`;
    if (role === "assistant") {
      bubble.classList.add("markdown-content");
      bubble.append(renderMarkdown(value));
    } else {
      bubble.textContent = value;
    }
    if (role === "assistant" && sources.length) {
      const list = document.createElement("div"); list.className = "chat-sources";
      for (const source of sources.slice(0, 6)) {
        let url;
        try { url = new URL(source.url, location.origin); } catch { continue; }
        if (!/^https?:$/.test(url.protocol)) continue;
        const link = document.createElement("a"); link.className = "chat-source";
        link.href = url.href; link.target = "_blank"; link.rel = "noopener noreferrer";
        link.textContent = source.title || "Open source";
        if (source.detail || source.kind) {
          const detail = document.createElement("small"); detail.textContent = [source.kind, source.detail].filter(Boolean).join(" · ");
          link.append(detail);
        }
        list.append(link);
      }
      if (list.childElementCount) bubble.append(list);
    }
    messages.append(bubble); scrollChat(); return bubble;
  };

  const setOpen = (open) => {
    panel.hidden = !open; panel.setAttribute("aria-hidden", String(!open));
    launcher.setAttribute("aria-expanded", String(open));
    if (open) input.focus(); else launcher.focus();
  };
  launcher.onclick = () => setOpen(panel.hidden);
  $("chat-close").onclick = () => setOpen(false);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !panel.hidden) setOpen(false); });

  addMessage("Hi! I can help with Bengaluru routes, recent news, upcoming events and weather. What are you looking for?", "assistant");
  api("/api/chat/status").then((result) => {
    aiEnabled = result.aiEnabled;
    status.textContent = aiEnabled ? "Groq AI · dashboard sources" : "Local data helper";
    status.classList.toggle("local-mode", !aiEnabled);
  }).catch(() => { status.textContent = "Routes · news · events"; });

  document.querySelectorAll("[data-prompt]").forEach((button) => {
    button.onclick = () => { input.value = button.dataset.prompt; form.requestSubmit(); };
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    input.value = "";
    const previousHistory = history.slice(-8);
    addMessage(message, "user");
    history.push({ role: "user", text: message });
    send.disabled = true;
    const pending = addMessage("Checking Bengaluru sources…", "assistant", [], "pending");
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history: previousHistory }),
      });
      const result = await response.json().catch(() => ({}));
      pending.remove();
      if (response.status === 401) { location.href = "/login.html"; return; }
      if (result.fallback) {
        const prefix = result.message ? `${result.message}\n\n` : "";
        addMessage(prefix + result.fallback.reply, "assistant", result.fallback.sources || []);
        history.push({ role: "assistant", text: result.fallback.reply });
      } else if (!response.ok) {
        addMessage(result.message || "I couldn't reach the assistant. Please try again.", "assistant");
      } else {
        if (result.mode === "groq" || result.aiEnabled) {
          status.textContent = "Groq AI · dashboard sources";
          status.classList.remove("local-mode");
        }
        addMessage(result.reply || "I couldn't form a response from the available data.", "assistant", result.sources || []);
        history.push({ role: "assistant", text: result.reply || "" });
      }
      history.splice(0, Math.max(0, history.length - 8));
    } catch {
      pending.remove(); addMessage("I couldn't reach the server. Please try again in a moment.", "assistant");
    } finally { send.disabled = false; input.focus(); }
  };
}

wireChat();
      if (count >= data.items.length) button.remove();
    } catch (e) {
      button.textContent = "Couldn't load more — try again";
      button.disabled = false;
    }
  };
}

function wireEventLocation() {
  const button = $("event-locate"), label = $("event-origin");
  if (!button || !label) return;
  button.onclick = () => {
    if (!navigator.geolocation) { label.textContent = "Location is not supported by this browser."; return; }
    button.disabled = true;
    label.textContent = "Getting your location…";
    navigator.geolocation.getCurrentPosition((pos) => {
      eventLoc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      try { localStorage.setItem("blr-event-loc", JSON.stringify(eventLoc)); } catch {}
      label.textContent = "Distances are from your current location.";
      $("event-grid").innerHTML = eventGridHtml($("event-sort").value);
      button.disabled = false;
    }, () => {
      label.textContent = "Couldn't access your location. Check browser permissions.";
      button.disabled = false;
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };
}

function wireRoute() {
  const from = $("a"), to = $("b"), button = $("route"), output = $("routes");
  if (!from || !to || !button || !output) return;
  const search = async () => {
    const a = from.value.trim(), b = to.value.trim();
    if (!a || !b) { output.textContent = "Enter both a starting point and a destination."; return; }
    button.disabled = true;
    output.textContent = "Finding route estimates…";
    try {
      const result = await api(`/api/route?from=${encodeURIComponent(a)}&to=${encodeURIComponent(b)}`);
      output.innerHTML = result.routes?.length
        ? result.routes.map((r, i) => `<div class="route-result"><b>${esc(r.name || `Route ${i + 1}`)}</b><p>${esc(r.distance || "Distance unavailable")} · ${esc(r.duration || "Time unavailable")}</p><small>${esc(r.summary || "Estimated route; live congestion is not included.")}</small></div>`).join("")
        : `<div class="empty">No route estimates were found. Try different place names.</div>`;
    } catch (e) {
      output.textContent = e.message || "Could not find a route.";
    } finally {
      button.disabled = false;
    }
  };
  button.onclick = search;
  [from, to].forEach((input) => input.addEventListener("keydown", (e) => { if (e.key === "Enter") search(); }));
  document.querySelectorAll("[data-spot]").forEach((link) => link.onclick = (e) => {
    e.preventDefault();
    to.value = link.dataset.spot;
    to.focus();
  });
}

function wireWeather() {
  const area = $("area"), search = $("wq"), button = $("here");
  if (!area || !search || !button) return;
  area.innerHTML = `<option value="">Choose an area</option>` + areasList.map((a) => `<option value="${esc(a.name)}">${esc(a.name)}</option>`).join("");
  if (loc && validLoc(loc)) area.value = "";
  const showWeather = async (point, label) => {
    writeNote(`Getting weather for ${label}…`);
    try {
      const w = await api(`/api/weather?lat=${point.lat}&lon=${point.lon}`);
      $("wxhead").textContent = label;
      $("wxcards").innerHTML = weatherCards(w);
      writeNote(`Weather updated ${ago(w.fetchedAt)}${w.stale ? " (cached)" : ""}.`);
    } catch (e) {
      $("wxhead").textContent = "Weather unavailable";
      $("wxcards").textContent = e.message;
    }
  };
  const selectArea = (name) => {
    const found = areasList.find((a) => a.name === name);
    if (!found) return;
    loc = { lat: found.lat, lon: found.lon };
    try { localStorage.setItem("blr-loc", JSON.stringify(loc)); } catch {}
    showWeather(loc, name);
    if (pin && map) pin.setLatLng([loc.lat, loc.lon]);
    if (map) map.setView([loc.lat, loc.lon], 13);
  };
  area.onchange = () => selectArea(area.value);
  button.onclick = () => {
    if (!navigator.geolocation) { writeNote("Location is not supported by this browser."); return; }
    button.disabled = true;
    writeNote("Getting your location…");
    navigator.geolocation.getCurrentPosition((pos) => {
      loc = { lat: pos.coords.latitude, lon: pos.coords.longitude };
      try { localStorage.setItem("blr-loc", JSON.stringify(loc)); } catch {}
      showWeather(loc, "Your location");
      if (pin && map) pin.setLatLng([loc.lat, loc.lon]);
      if (map) map.setView([loc.lat, loc.lon], 13);
      button.disabled = false;
    }, () => {
      writeNote("Couldn't access your location. Check browser permissions.");
      button.disabled = false;
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
  };
  search.onchange = async () => {
    const query = search.value.trim();
    if (!query) return;
    try {
      const data = await api(`/api/geocode?q=${encodeURIComponent(query)}`);
      if (!data.location) { writeNote("Place not found. Try another search."); return; }
      loc = { lat: data.location.lat, lon: data.location.lon };
      try { localStorage.setItem("blr-loc", JSON.stringify(loc)); } catch {}
      showWeather(loc, data.location.name || query);
      if (pin && map) pin.setLatLng([loc.lat, loc.lon]);
      if (map) map.setView([loc.lat, loc.lon], 13);
    } catch (e) {
      writeNote(e.message);
    }
  };
  const initial = validLoc(loc) ? loc : { lat: 12.9716, lon: 77.5946 };
  showWeather(initial, validLoc(loc) ? "Saved location" : "Central Bengaluru");
  if (window.L) setupMap(initial);
  else loadLeaflet().then(() => setupMap(initial)).catch(() => writeNote("Map could not be loaded."));
}

function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletReady) return leafletReady;
  leafletReady = new Promise((resolve, reject) => {
    const css = document.createElement("link");
    css.rel = "stylesheet";
    css.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
    document.head.append(css);
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  return leafletReady;
}

function setupMap(initial) {
  const el = $("map");
  if (!el || !window.L) return;
  if (map) { map.remove(); map = null; pin = null; }
  map = L.map(el).setView([initial.lat, initial.lon], 12);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    maxZoom: 19,
  }).addTo(map);
  pin = L.marker([initial.lat, initial.lon], { draggable: true }).addTo(map);
  pin.on("dragend", () => {
    const p = pin.getLatLng();
    loc = { lat: p.lat, lon: p.lng };
    try { localStorage.setItem("blr-loc", JSON.stringify(loc)); } catch {}
    showWeather(loc, "Selected map location");
  });
  map.on("click", (e) => {
    pin.setLatLng(e.latlng);
    loc = { lat: e.latlng.lat, lon: e.latlng.lng };
    try { localStorage.setItem("blr-loc", JSON.stringify(loc)); } catch {}
    showWeather(loc, "Selected map location");
  });
  setTimeout(() => map?.invalidateSize(), 100);
}

function wirePassword() {
  const current = $("cur"), next = $("np"), repeat = $("np2"), button = $("pwgo"), message = $("pwmsg");
  button.onclick = async () => {
    if (!current.value || !next.value || !repeat.value) { message.textContent = "Fill in all three fields."; return; }
    if (next.value.length < 8) { message.textContent = "Use at least 8 characters."; return; }
    if (next.value !== repeat.value) { message.textContent = "The new passwords don't match."; return; }
    button.disabled = true;
    message.textContent = "Updating…";
    try {
      const response = await fetch("/api/password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: current.value, newPassword: next.value }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.message || "Could not update password.");
      message.textContent = "Password updated.";
      current.value = next.value = repeat.value = "";
    } catch (e) {
      message.textContent = e.message;
    } finally {
      button.disabled = false;
    }
  };
}
  // Render a small, safe subset of Markdown without injecting raw HTML.
  // This keeps assistant formatting readable while treating model output as untrusted text.
  const renderInlineMarkdown = (text, parent) => {
    const tokenPattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/g;
    let last = 0;
    let match;

    while ((match = tokenPattern.exec(text))) {
      if (match.index > last) {
        parent.append(document.createTextNode(text.slice(last, match.index)));
      }

      const token = match[0];
      let node = null;

      if (token.startsWith("**") || token.startsWith("__")) {
        node = document.createElement("strong");
        node.textContent = token.slice(2, -2);
      } else if (token.startsWith("`")) {
        node = document.createElement("code");
        node.textContent = token.slice(1, -1);
      } else if (token.startsWith("*") || token.startsWith("_")) {
        node = document.createElement("em");
        node.textContent = token.slice(1, -1);
      } else {
        const linkMatch = token.match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/);
        if (linkMatch) {
          try {
            const url = new URL(linkMatch[2]);
            if (url.protocol === "http:" || url.protocol === "https:") {
              node = document.createElement("a");
              node.href = url.href;
              node.target = "_blank";
              node.rel = "noopener noreferrer";
              node.textContent = linkMatch[1];
            }
          } catch {}
        }
      }

      parent.append(node || document.createTextNode(token));
      last = tokenPattern.lastIndex;
    }

    if (last < text.length) {
      parent.append(document.createTextNode(text.slice(last)));
    }
  };

  const renderMarkdown = (value) => {
    const fragment = document.createDocumentFragment();
    const lines = String(value ?? "").replace(/\r\n?/g, "\n").split("\n");
    let paragraph = [];
    let list = null;
    let listType = null;

    const flushParagraph = () => {
      if (!paragraph.length) return;
      const p = document.createElement("p");
      renderInlineMarkdown(paragraph.join(" "), p);
      fragment.append(p);
      paragraph = [];
    };

    const closeList = () => {
      if (list) fragment.append(list);
      list = null;
      listType = null;
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();

      if (!line) {
        flushParagraph();
        closeList();
        continue;
      }

      const heading = line.match(/^(#{1,3})\s+(.+)$/);
      if (heading) {
        flushParagraph();
        closeList();
        const h = document.createElement(`h${heading[1].length + 1}`);
        renderInlineMarkdown(heading[2], h);
        fragment.append(h);
        continue;
      }

      const bullet = line.match(/^[-*•]\s+(.+)$/);
      const numbered = line.match(/^\d+[.)]\s+(.+)$/);
      if (bullet || numbered) {
        flushParagraph();
        const nextType = bullet ? "ul" : "ol";
        if (!list || listType !== nextType) {
          closeList();
          list = document.createElement(nextType);
          listType = nextType;
        }
        const li = document.createElement("li");
        renderInlineMarkdown((bullet || numbered)[1], li);
        list.append(li);
        continue;
      }

      closeList();
      paragraph.push(line);
    }

    flushParagraph();
    closeList();
    return fragment;
  };

  const addMessage = (value, role, sources = [], extra = "") => {
    const bubble = document.createElement("div");
    bubble.className = `chat-message ${role}${extra ? ` ${extra}` : ""}`;
    if (role === "assistant") {
      bubble.classList.add("markdown-content");
      bubble.append(renderMarkdown(value));
    } else {
      bubble.textContent = value;
    }
    if (role === "assistant" && sources.length) {
      const list = document.createElement("div"); list.className = "chat-sources";
      for (const source of sources.slice(0, 6)) {
        let url;
        try { url = new URL(source.url, location.origin); } catch { continue; }
        if (!/^https?:$/.test(url.protocol)) continue;
        const link = document.createElement("a"); link.className = "chat-source";
        link.href = url.href; link.target = "_blank"; link.rel = "noopener noreferrer";
        link.textContent = source.title || "Open source";
        if (source.detail || source.kind) {
          const detail = document.createElement("small"); detail.textContent = [source.kind, source.detail].filter(Boolean).join(" · ");
          link.append(detail);
        }
        list.append(link);
      }
      if (list.childElementCount) bubble.append(list);
    }
    messages.append(bubble); scrollChat(); return bubble;
  };

  const setOpen = (open) => {
    panel.hidden = !open; panel.setAttribute("aria-hidden", String(!open));
    launcher.setAttribute("aria-expanded", String(open));
    if (open) input.focus(); else launcher.focus();
  };
  launcher.onclick = () => setOpen(panel.hidden);
  $("chat-close").onclick = () => setOpen(false);
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !panel.hidden) setOpen(false); });

  addMessage("Hi! I can help with Bengaluru routes, recent news, upcoming events and weather. What are you looking for?", "assistant");
  api("/api/chat/status").then((result) => {
    aiEnabled = result.aiEnabled;
    status.textContent = aiEnabled ? "Groq AI · dashboard sources" : "Local data helper";
    status.classList.toggle("local-mode", !aiEnabled);
  }).catch(() => { status.textContent = "Routes · news · events"; });

  document.querySelectorAll("[data-prompt]").forEach((button) => {
    button.onclick = () => { input.value = button.dataset.prompt; form.requestSubmit(); };
  });
  form.onsubmit = async (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message || send.disabled) return;
    input.value = "";
    const previousHistory = history.slice(-8);
    addMessage(message, "user");
    history.push({ role: "user", text: message });
    send.disabled = true;
    const pending = addMessage("Checking Bengaluru sources…", "assistant", [], "pending");
    try {
      const response = await fetch("/api/chat", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, history: previousHistory }),
      });
      const result = await response.json().catch(() => ({}));
      pending.remove();
      if (response.status === 401) { location.href = "/login.html"; return; }
      if (result.fallback) {
        const prefix = result.message ? `${result.message}\n\n` : "";
        addMessage(prefix + result.fallback.reply, "assistant", result.fallback.sources || []);
        history.push({ role: "assistant", text: result.fallback.reply });
      } else if (!response.ok) {
        addMessage(result.message || "I couldn't reach the assistant. Please try again.", "assistant");
      } else {
        if (result.mode === "groq" || result.aiEnabled) {
          status.textContent = "Groq AI · dashboard sources";
          status.classList.remove("local-mode");
        }
        addMessage(result.reply || "I couldn't form a response from the available data.", "assistant", result.sources || []);
        history.push({ role: "assistant", text: result.reply || "" });
      }
      history.splice(0, Math.max(0, history.length - 8));
    } catch {
      pending.remove(); addMessage("I couldn't reach the server. Please try again in a moment.", "assistant");
    } finally { send.disabled = false; input.focus(); }
  };
}

wireChat();
