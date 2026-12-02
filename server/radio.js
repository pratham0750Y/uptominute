import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import net from "node:net";
import { Readable } from "node:stream";
import tls from "node:tls";
import { BENGALURU_RADIO } from "./sources.js";

const MIRRORS = ["de1", "fi1", "at1", "all"];
const BASE_QUERIES = [
  { name: "Bengaluru" }, { name: "Bangalore" }, { state: "Karnataka" },
  { tag: "bengaluru" }, { tag: "bangalore" }, { language: "kannada" },
];
const CITY_NAME = /bangalore|bengaluru/i;
const KANNADA_META = /karnataka|kannada/i;
const OTHER_PLACES = /\b(mumbai|delhi|chennai|kolkata|hyderabad|pune|ahmedabad|jaipur|lucknow|kochi|cochin|goa|punjab|gujarat|maharashtra|tamil|telugu|malayalam|marathi|bengali|kerala|telangana|andhra|bhopal|indore|nagpur|patna|ranchi|chandigarh|kanpur|surat|vadodara|coimbatore|madurai|visakhapatnam|vijayawada|trivandrum|thiruvananthapuram|mangalore|mangaluru|mysore|mysuru|hubli|belgaum|kalaburagi|dubai|uae|usa|uk|london)\b/i;
const MAX_ALLOWED = 2000;
const normalizeName = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

export function isPrivateIp(address) {
  const ip = String(address ?? "").trim().toLowerCase();
  const v = isIP(ip);
  if (v === 4) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127
      || (a === 100 && b >= 64 && b <= 127)
      || (a === 169 && b === 254)
      || (a === 172 && b >= 16 && b <= 31)
      || (a === 192 && b === 168)
      || a >= 224;
  }
  if (v === 6) {
    if (ip === "::" || ip === "::1" || ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
    if (ip.startsWith("::ffff:")) return isPrivateIp(ip.slice(7));
    return false;
  }
  return true;
}

export function parseStreamUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.trim());
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password || !url.hostname) return null;
    const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
    if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) return null;
    if (isIP(host) && isPrivateIp(host)) return null;
    return url;
  } catch {
    return null;
  }
}

function classifyStream(rawUrl, hlsFlag = false) {
  const url = parseStreamUrl(rawUrl);
  if (!url) return null;
  const isHls = Boolean(hlsFlag) || /\.m3u8$/i.test(url.pathname);
  const isPlaylist = !isHls && /\.(m3u|pls|asx|xspf)$/i.test(url.pathname);
  const directHttps = url.protocol === "https:" && !isHls && !isPlaylist;
  const rank = directHttps ? 0 : (!isHls && !isPlaylist) ? 1 : 2;
  return { href: url.href, isHls, isPlaylist, directHttps, rank };
}

export const proxyStreamPath = (href, isHls = false) =>
  `/api/radio/stream?src=${encodeURIComponent(href)}${isHls ? "&hls=1" : ""}`;

function buildQueries(stations) {
  const seen = new Set();
  const list = [];
  const add = (q) => {
    const key = JSON.stringify(q);
    if (!seen.has(key)) { seen.add(key); list.push(q); }
  };
  BASE_QUERIES.forEach(add);
  for (const st of stations) {
    const first = st.match?.[0]?.trim();
    if (first) add({ name: first });
    if (st.match?.some((m) => /akashvani/i.test(m))) add({ name: "akashvani" });
  }
  return list;
}

async function searchDirectory(query, fetchImpl) {
  const params = new URLSearchParams({
    ...query, countrycode: "IN", hidebroken: "true", order: "clickcount", reverse: "true", limit: "100",
  });
  for (const mirror of MIRRORS) {
    try {
      const response = await fetchImpl(`https://${mirror}.api.radio-browser.info/json/stations/search?${params}`, {
        signal: AbortSignal.timeout(6000), headers: { "user-agent": "NammaBengaluruLive/1.0" },
      });
      if (!response.ok) { await response.body?.cancel(); continue; }
      const rows = await response.json();
      if (Array.isArray(rows)) return rows;
    } catch { /* try the next mirror */ }
  }
  throw new Error("Radio Browser mirrors are unavailable");
}

function stationResult(station, rows, allowUrl) {
  const terms = (station.match || [station.name]).map(normalizeName).filter(Boolean);
  const buckets = [[], [], []]; // 0: Bengaluru, 1: Karnataka/Kannada, 2: India brand fallback
  for (const entry of rows) {
    if (!entry || !terms.some((term) => normalizeName(entry.name).includes(term))) continue;
    const meta = `${entry.name || ""} ${entry.tags || ""} ${entry.state || ""} ${entry.language || ""}`;
    const nameAndTags = `${entry.name || ""} ${entry.tags || ""}`;
    let tier = -1;
    if (CITY_NAME.test(meta) && !OTHER_PLACES.test(entry.name || "")) tier = 0;
    else if (KANNADA_META.test(meta) && !OTHER_PLACES.test(nameAndTags)) tier = 1;
    else if ((!entry.countrycode || /^in$/i.test(entry.countrycode)) && !OTHER_PLACES.test(meta)) tier = 2;
    if (tier < 0) continue;

    const candidates = [entry.url_resolved, entry.url]
      .map((u) => classifyStream(u, Number(entry.hls) === 1))
      .filter(Boolean)
      .sort((a, b) => a.rank - b.rank);
    for (const item of candidates) buckets[tier].push(item);
  }

  const ordered = [];
  const manual = classifyStream(station.stream);
  if (manual) ordered.push(manual);
  for (const bucket of buckets) {
    bucket.sort((a, b) => a.rank - b.rank);
    ordered.push(...bucket);
  }

  const seenHref = new Set();
  const unique = ordered.filter((item) => seenHref.has(item.href) ? false : seenHref.add(item.href));
  const playable = [];
  const pushPlayable = (url) => { if (!playable.includes(url)) playable.push(url); };

  for (const item of unique.slice(0, 4)) {
    allowUrl(item.href);
    const proxied = proxyStreamPath(item.href, item.isHls);
    pushPlayable(proxied);
    if (item.directHttps) pushPlayable(item.href);
  }

  const streams = playable.slice(0, 5);
  return {
    name: station.name,
    freq: station.freq,
    stream: streams[0] ?? null,
    alternates: streams.slice(1),
    tags: "FM · Bengaluru",
  };
}

function inferAudioType(contentType, pathname) {
  const ct = String(contentType || "").split(";")[0].trim().toLowerCase();
  if (ct === "audio/aacp") return "audio/aac";
  if (ct.startsWith("audio/") || ct === "application/ogg" || ct === "video/mp2t") return ct;
  if (/\.aac$/i.test(pathname)) return "audio/aac";
  if (/\.(ogg|oga|opus)$/i.test(pathname)) return "audio/ogg";
  if (/\.ts$/i.test(pathname)) return "video/mp2t";
  return "audio/mpeg";
}

function rewriteHlsManifest(text, baseUrl, allowUrl) {
  const resolveAndProxy = (ref) => {
    const resolved = parseStreamUrl(new URL(ref.trim(), baseUrl).href);
    if (!resolved) return ref;
    allowUrl(resolved.href);
    const isChildManifest = /\.m3u8$/i.test(resolved.pathname);
    return proxyStreamPath(resolved.href, isChildManifest);
  };
  return text.split(/\r?\n/).map((line) => {
    const trimmed = line.trim();
    if (!trimmed) return line;
    if (trimmed.startsWith("#")) {
      return line.replace(/URI="([^"]+)"/gi, (_m, uri) => `URI="${resolveAndProxy(uri)}"`);
    }
    return resolveAndProxy(trimmed);
  }).join("\n");
}

function extractPlaylistTarget(text, baseUrl) {
  const plsMatch = text.match(/^\s*File\d+\s*=\s*(\S+)/im);
  if (plsMatch) {
    try { return new URL(plsMatch[1].trim(), baseUrl).href; } catch { return null; }
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    try { return new URL(line, baseUrl).href; } catch { continue; }
  }
  return null;
}

function openIcyStream(url, signal) {
  return new Promise((resolve, reject) => {
    const isTls = url.protocol === "https:";
    const port = Number(url.port) || (isTls ? 443 : 80);
    const socket = isTls
      ? tls.connect({ host: url.hostname, port, servername: url.hostname })
      : net.connect({ host: url.hostname, port });
    const onAbort = () => { socket.destroy(); reject(new Error("Stream aborted")); };
    signal?.addEventListener("abort", onAbort, { once: true });
    socket.setTimeout(8000, () => { socket.destroy(); reject(new Error("Stream timeout")); });

    let headerBuf = Buffer.alloc(0);
    let settled = false;
    socket.once("connect", () => {
      const path = `${url.pathname || "/"}${url.search || ""}`;
      socket.write(`GET ${path} HTTP/1.0\r\nHost: ${url.host}\r\nUser-Agent: NammaBengaluruLive/1.0\r\nIcy-MetaData: 0\r\nConnection: close\r\n\r\n`);
    });
    socket.on("data", function onHeader(chunk) {
      headerBuf = Buffer.concat([headerBuf, chunk]);
      const idx = headerBuf.indexOf("\r\n\r\n");
      if (idx === -1) {
        if (headerBuf.length > 16_384) { socket.destroy(); reject(new Error("Invalid stream header")); }
        return;
      }
      socket.off("data", onHeader);
      socket.setTimeout(0);
      settled = true;
      const head = headerBuf.subarray(0, idx).toString("latin1");
      const rest = headerBuf.subarray(idx + 4);
      const firstLine = head.split("\r\n")[0] || "";
      if (!/^(ICY|HTTP\/1\.[01])\s+200\b/i.test(firstLine)) {
        socket.destroy();
        reject(new Error("Upstream stream rejected connection"));
        return;
      }
      const ctMatch = head.match(/^content-type:\s*([^\r\n]+)/im);
      if (rest.length) socket.unshift(rest);
      resolve({ stream: socket, contentType: inferAudioType(ctMatch?.[1], url.pathname) });
    });
    socket.once("error", (err) => { if (!settled) reject(err); });
    socket.once("close", () => { signal?.removeEventListener("abort", onAbort); if (!settled) reject(new Error("Stream closed")); });
  });
}

export function createRadio({ fetchImpl = fetch, lookupImpl = lookup, stations = BENGALURU_RADIO, now = Date.now } = {}) {
  let lastGood, cached, expires = 0, pending;
  const allowed = new Set();
  const allowUrl = (href) => {
    if (!href) return;
    if (allowed.has(href)) allowed.delete(href);
    else if (allowed.size >= MAX_ALLOWED) allowed.delete(allowed.values().next().value);
    allowed.add(href);
  };
  for (const st of stations) {
    const manual = parseStreamUrl(st.stream);
    if (manual) allowUrl(manual.href);
  }

  async function assertPublicHost(url) {
    const host = url.hostname.replace(/^\[|\]$/g, "");
    if (isIP(host)) {
      if (isPrivateIp(host)) throw new Error("Blocked private stream address");
      return;
    }
    const records = await lookupImpl(host, { all: true });
    if (!Array.isArray(records) || !records.length || records.some((r) => isPrivateIp(r.address))) {
      throw new Error("Blocked non-public stream host");
    }
  }

  async function load() {
    const queries = buildQueries(stations);
    const results = await Promise.allSettled(queries.map((query) => searchDirectory(query, fetchImpl)));
    const rows = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
    const directoryUnavailable = results.every((result) => result.status === "rejected");
    const fresh = {
      stations: stations.map((station) => stationResult(station, rows, allowUrl)),
      source: "Bengaluru FM list, streams from radio-browser.info",
      fetchedAt: new Date(now()).toISOString(),
    };
    if (!directoryUnavailable) lastGood = fresh;
    cached = directoryUnavailable && lastGood ? { ...lastGood, stale: true } : fresh;
    if (directoryUnavailable) cached = { ...cached, directoryUnavailable: true };
    const retrySoon = results.some((result) => result.status === "rejected") || cached.stations.some((station) => !station.stream);
    expires = now() + (directoryUnavailable ? 60e3 : retrySoon ? 10 * 60e3 : 60 * 60e3);
    return cached;
  }

  const getRadio = async () => {
    if (now() < expires) return cached;
    pending ??= load().finally(() => { pending = undefined; });
    return pending;
  };

  getRadio.stream = async (req, res, src, json) => {
    const initial = parseStreamUrl(src);
    if (!initial) return json(res, 400, { error: "bad_request", message: "Invalid stream URL" });
    if (!allowed.has(initial.href) && !cached) await getRadio().catch(() => {});
    if (!allowed.has(initial.href)) return json(res, 403, { error: "forbidden", message: "Unrecognized radio stream" });

    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once("close", abort);

    async function connectStream(targetUrl, depth = 0) {
      if (depth > 5) throw new Error("Too many stream redirects");
      await assertPublicHost(targetUrl);

      let response;
      const connectTimer = setTimeout(() => controller.abort(), 10_000);
      connectTimer.unref?.();
      try {
        response = await fetchImpl(targetUrl.href, {
          redirect: "manual",
          signal: controller.signal,
          headers: { "user-agent": "NammaBengaluruLive/1.0", "icy-metadata": "0", accept: "*/*" },
        });
      } catch (err) {
        clearTimeout(connectTimer);
        const msg = `${err?.message || ""} ${err?.cause?.code || ""} ${err?.cause?.message || ""}`;
        if (fetchImpl === fetch && /HPE_INVALID_CONSTANT|ICY|invalid.*http/i.test(msg)) {
          const icy = await openIcyStream(targetUrl, controller.signal);
          res.writeHead(200, { "content-type": icy.contentType, "cache-control": "no-store" });
          icy.stream.on("error", () => res.destroy());
          icy.stream.pipe(res);
          return;
        }
        throw err;
      }
      clearTimeout(connectTimer);

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const loc = response.headers.get("location");
        await response.body?.cancel();
        const nextUrl = loc ? parseStreamUrl(new URL(loc, targetUrl.href).href) : null;
        if (!nextUrl) throw new Error("Invalid stream redirect");
        allowUrl(nextUrl.href);
        return connectStream(nextUrl, depth + 1);
      }
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`Stream returned HTTP ${response.status}`);
      }

      const ct = (response.headers.get("content-type") || "").toLowerCase();
      const isM3uLike = /\.m3u8?$/i.test(targetUrl.pathname) || /mpegurl/i.test(ct);
      const isPlsLike = /\.pls$/i.test(targetUrl.pathname) || /scpls|pls\+xml/i.test(ct);
      if (isM3uLike || isPlsLike) {
        const text = (await response.text()).slice(0, 512_000);
        if (/#EXT-X-/i.test(text)) {
          const body = rewriteHlsManifest(text, targetUrl.href, allowUrl);
          res.writeHead(200, { "content-type": "application/vnd.apple.mpegurl; charset=utf-8", "cache-control": "no-store" });
          res.end(body);
          return;
        }
        const resolved = extractPlaylistTarget(text, targetUrl.href);
        const nextUrl = resolved ? parseStreamUrl(resolved) : null;
        if (!nextUrl) throw new Error("Playlist did not contain a playable stream");
        allowUrl(nextUrl.href);
        return connectStream(nextUrl, depth + 1);
      }

      res.writeHead(200, {
        "content-type": inferAudioType(ct, targetUrl.pathname),
        "cache-control": "no-store",
      });
      const nodeStream = Readable.fromWeb(response.body);
      nodeStream.on("error", () => res.destroy());
      nodeStream.pipe(res);
    }

    try {
      await connectStream(initial);
    } catch {
      res.off("close", abort);
      if (!res.headersSent) json(res, 502, { error: "stream_unavailable", message: "Radio stream could not be played right now." });
      else res.destroy();
    }
  };

  return getRadio;
}
