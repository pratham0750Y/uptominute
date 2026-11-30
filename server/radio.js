import { BENGALURU_RADIO } from "./sources.js";

const MIRRORS = ["de1", "nl1"];
const QUERIES = [
  { name: "Bengaluru" }, { name: "Bangalore" }, { state: "Karnataka" },
  { tag: "bengaluru" }, { tag: "bangalore" },
];
const CITY_NAME = /bangalore|bengaluru/i;
const normalizeName = (text) => String(text ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

async function searchDirectory(query, fetchImpl) {
  const params = new URLSearchParams({
    ...query, countrycode: "IN", hidebroken: "true", order: "clickcount", reverse: "true", limit: "100",
  });
  for (const mirror of MIRRORS) {
    try {
      const response = await fetchImpl(`https://${mirror}.api.radio-browser.info/json/stations/search?${params}`, {
        signal: AbortSignal.timeout(4000), headers: { "user-agent": "NammaBengaluruLive/1.0" },
      });
      if (!response.ok) { await response.body?.cancel(); continue; }
      const rows = await response.json();
      if (Array.isArray(rows)) return rows;
    } catch { /* try the next mirror */ }
  }
  throw new Error("Radio Browser mirrors are unavailable");
}

function directStream(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    // Secure pages need HTTPS audio; playlist URLs are not direct audio sources.
    if (url.protocol === "https:" && !url.username && !url.password && !/\.(m3u8?|pls|asx|xspf)$/i.test(url.pathname)) return url.href;
  } catch { /* invalid URL */ }
  return null;
}

function stationResult(station, rows) {
  const terms = station.match.map(normalizeName);
  const city = [], state = [];
  for (const entry of rows) {
    if (!terms.some((term) => normalizeName(entry?.name).includes(term))) continue;
    if (Number(entry.hls) === 1) continue;
    const stream = directStream(entry.url_resolved) || directStream(entry.url);
    if (!stream) continue;
    if (CITY_NAME.test(`${entry.name} ${entry.tags || ""} ${entry.state || ""}`)) city.push(stream);
    else if (/karnataka/i.test(entry.state || "")) state.push(stream);
  }
  const streams = [...new Set([directStream(station.stream), ...city, ...state].filter(Boolean))].slice(0, 3);
  return { name: station.name, freq: station.freq, stream: streams[0] ?? null, alternates: streams.slice(1), site: station.site, tags: "FM · Bengaluru" };
}

export function createRadio({ fetchImpl = fetch, stations = BENGALURU_RADIO, now = Date.now } = {}) {
  let lastGood, cached, expires = 0, pending;
  async function load() {
    const results = await Promise.allSettled(QUERIES.map((query) => searchDirectory(query, fetchImpl)));
    const rows = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
    const directoryUnavailable = results.every((result) => result.status === "rejected");
    const fresh = {
      stations: stations.map((station) => stationResult(station, rows)),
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
  return async () => {
    if (now() < expires) return cached;
    pending ??= load().finally(() => { pending = undefined; });
    return pending;
  };
}
