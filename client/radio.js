let hlsReady = null;

function loadHls() {
  if (typeof window === "undefined" || typeof document === "undefined") return Promise.reject(new Error("No DOM"));
  if (window.Hls) return Promise.resolve(window.Hls);
  hlsReady ||= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.17/hls.min.js";
    script.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error("HLS unavailable")));
    script.onerror = () => { hlsReady = null; reject(new Error("Could not load HLS player")); };
    document.head.append(script);
  });
  return hlsReady;
}

const isHlsUrl = (url) => /[?&]hls=1\b|\.m3u8(\?|$)/i.test(String(url || ""));

export function wireRadio(player, status, buttons) {
  let current = 0;
  let activeButton = null;
  let hls = null;
  const list = [...buttons];

  function destroyHls() {
    if (hls) {
      hls.destroy();
      hls = null;
    }
  }

  function syncButtons(playingButton) {
    activeButton = playingButton;
    for (const btn of list) {
      const active = btn === playingButton;
      if ("textContent" in btn || btn.nodeType) btn.textContent = active ? "Stop" : "Play";
      btn.setAttribute?.("aria-pressed", String(active));
      btn.closest?.(".radio-card")?.classList?.toggle("is-playing", active);
    }
  }

  function stopPlayback(message) {
    ++current;
    destroyHls();
    player.onerror = player.onplaying = null;
    player.pause?.();
    player.removeAttribute?.("src");
    player.load?.();
    syncButtons(null);
    if (message && status) status.textContent = message;
  }

  player._stopRadio = () => stopPlayback();

  for (const button of list) {
    button.onclick = () => {
      const station = button.dataset.station;
      if (activeButton === button && player.paused === false) {
        stopPlayback(`Stopped ${station}`);
        return;
      }

      let streams = [];
      try { streams = JSON.parse(button.dataset.streams || "[]"); } catch {}

      function tryStream(index) {
        const attempt = ++current;
        const retry = () => {
          if (attempt === current && player.isConnected) tryStream(index + 1);
        };
        destroyHls();
        player.onerror = player.onplaying = null;

        if (index >= streams.length) {
          player.pause?.();
          player.removeAttribute?.("src");
          player.load?.();
          syncButtons(null);
          status.textContent = `${station}: stream is temporarily unavailable right now. Try again shortly or pick another station.`;
          return;
        }

        syncButtons(button);
        const stream = streams[index];
        status.textContent = `${index ? "Trying another stream for" : "Connecting to"} ${station}…`;
        player.onplaying = () => {
          if (attempt === current) status.textContent = `Playing ${station}`;
        };

        const useHlsJs = isHlsUrl(stream)
          && typeof document !== "undefined"
          && !player.canPlayType?.("application/vnd.apple.mpegurl");

        if (useHlsJs) {
          loadHls().then((Hls) => {
            if (attempt !== current || !player.isConnected) return;
            if (!Hls.isSupported()) { retry(); return; }
            hls = new Hls({ enableWorker: true, lowLatencyMode: true });
            hls.on(Hls.Events.ERROR, (_ev, data) => {
              if (data?.fatal) retry();
            });
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              if (attempt !== current) return;
              player.play().catch((err) => {
                if (attempt !== current || !player.isConnected || err.name === "AbortError") return;
                if (err.name === "NotAllowedError") status.textContent = `${station}: press Play on the audio controls to listen.`;
                else retry();
              });
            });
            hls.loadSource(stream);
            hls.attachMedia(player);
          }).catch(retry);
          return;
        }

        player.src = stream;
        player.onerror = () => { if (player.error || player.error === undefined) retry(); };
        // Start in the click handler, without a network request that can consume the user gesture.
        player.play().catch((err) => {
          if (attempt !== current || !player.isConnected || err.name === "AbortError") return;
          if (err.name === "NotAllowedError") {
            syncButtons(null);
            status.textContent = `${station}: press Play on the audio controls to listen.`;
          } else {
            retry();
          }
        });
      }

      tryStream(0);
    };
  }
}
