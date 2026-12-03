// Live Bengaluru events from SerpApi's Google Events engine, refreshed on a timer.
// - One SerpApi search per refresh (default every 12 h), so ~60 calls a month.
// - The last result is saved to disk, so a restart or redeploy does not spend a credit.
// - A monthly call counter stops requests before the free quota runs out.
// - If there is no key, the quota is used up or SerpApi fails, the curated list is used.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DATE_RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/gi;
const IST = "+05:30";
const pad = (n) => String(n).padStart(2, "0");
const istParts = (ms) => {
  const d = new Date(ms + 5.5 * 3600e3);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() };
};
const istMonthKey = (ms) => { const p = istParts(ms); return `${p.y}-${pad(p.m)}`; };

// "6 – 10 PM", "6:30 PM", "10 AM – 4 PM" -> [{h, min}, ...] (24 h clock)
function parseTimes(text) {
  const clean = text.replace(DATE_RE, " ").replace(/\b20\d{2}\b/g, " ").replace(/GMT\s*[+-]\s*\d{1,2}(:\d{2})?/gi, " ")
    .replace(/\b(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?/gi, " ");
  const re = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)?/gi;
  const found = [];
  let m;
  while ((m = re.exec(clean))) {
    const h = +m[1], min = m[2] ? +m[2] : 0;
    if (h > 23 || min > 59 || (!m[3] && !/[–-]/.test(clean))) continue;
    found.push({ h, min, mer: m[3]?.toLowerCase() });
  }
  // A bare first time ("6 – 10 PM") takes the meridiem of the next time that has one.
  return found.slice(0, 2).map((t, i, all) => {
    const mer = t.mer || all.slice(i + 1).find((x) => x.mer)?.mer;
    let h = t.h;
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
    return { h, min: t.min };
  });
}

// Turns a SerpApi event's date block into ISO start/end times in IST, or null if unreadable.
export function parseSerpDates(date, nowMs) {
  const text = `${date?.when || ""} ${date?.start_date || ""}`;
  const days = [...text.matchAll(DATE_RE)].map((m) => ({ mon: MONTHS[m[1].toLowerCase()], day: +m[2] }));
  if (!days.length) return null;
  const today = istParts(nowMs);
  const yearFor = ({ mon, day }) => {
    // Dates more than ~60 days in the past are assumed to be next year's.
    const t = Date.UTC(today.y, mon - 1, day) - Date.UTC(today.y, today.m - 1, today.d);
    return t < -60 * 86400e3 ? today.y + 1 : today.y;
  };
  const first = days[0], last = days[days.length - 1];
  const times = parseTimes(date?.when || "");
  const iso = (dt, t, fallback) => `${yearFor(dt)}-${pad(dt.mon)}-${pad(dt.day)}T${t ? `${pad(t.h)}:${pad(t.min)}` : fallback}:00${IST}`;
  const startAt = iso(first, times[0], "00:00");
  let endAt = iso(last, times[1], "23:59");
  if (new Date(endAt) <= new Date(startAt)) endAt = iso(last, null, "23:59");
  if (Number.isNaN(new Date(startAt)) || Number.isNaN(new Date(endAt))) return null;
  return { startAt, endAt };
}

const CATEGORIES = [
  [/marathon|\brun\b|cyclathon|sports?|cricket|football/i, "Sports & fitness"],
  [/concert|live in|music|dj|band|jazz|festival of music|gig/i, "Music"],
  [/comedy|stand-?up/i, "Comedy"],
  [/summit|conference|hackathon|meetup|workshop|\bai\b|tech|developer|startup/i, "Technology"],
  [/art|exhibition|theatre|theater|dance|culture|book|literature|jatre|jathre/i, "Arts & culture"],
  [/food|brunch|wine|market|dinner/i, "Food & drink"],
];
const categoryFor = (title) => CATEGORIES.find(([re]) => re.test(title))?.[1] || "Events";

const safeUrl = (u) => (typeof u === "string" && /^https?:\/\//i.test(u) ? u : "");

// Converts one SerpApi `events_results` entry into the app's event shape (or null to skip it).
export function parseSerpEvent(raw, { areas = [], city, nowMs = Date.now() } = {}) {
  const title = String(raw?.title || "").trim();
  const dates = parseSerpDates(raw?.date, nowMs);
  const ticket = (raw?.ticket_info || []).find((t) => safeUrl(t?.link));
  const registration = safeUrl(ticket?.link) || safeUrl(raw?.link);
  if (!title || !dates || !registration) return null;
  const address = Array.isArray(raw.address) ? raw.address.join(", ") : String(raw.address || "");
  const haystack = `${address} ${raw.venue?.name || ""}`.toLowerCase();
  const area = areas.find((a) => haystack.includes(a.name.toLowerCase().replace(/\s*\(.*\)/, "")));
  const venue = String(raw.venue?.name || (Array.isArray(raw.address) ? raw.address[0] : "") || "Venue to be announced").trim();
  const place = String(Array.isArray(raw.address) ? raw.address[1] || "" : "").split(",")[0].trim();
  return {
    id: "live-" + createHash("sha1").update(`${title}|${dates.startAt}`).digest("hex").slice(0, 12),
    title, category: categoryFor(title), ...dates,
    venue, area: area?.name || place || "Bengaluru",
    lat: area?.lat ?? null, lon: area?.lon ?? null,   // unknown location stays null; never fake a distance
    registration, registrationLabel: ticket?.link_type === "tickets" ? "Get tickets" : "Event details",
    price: "Check event page", live: true,
  };
}

const MIN_LIVE = 10;
const normTitle = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function createEvents({
  curated = [], areas = [], city, file, fetchImpl = (...a) => fetch(...a),
  now = () => Date.now(), env = process.env,
} = {}) {
  let state = { fetchedAt: 0, items: [], month: "", calls: 0, nextTryAt: 0 };
  let loaded = false, inflight = null;

  const load = () => {
    if (loaded) return;
    loaded = true;
    try { state = { ...state, ...JSON.parse(readFileSync(file, "utf8")) }; } catch { /* no cache yet */ }
  };
  const save = () => {
    try { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(state)); }
    catch (err) { console.warn("Could not save events cache:", err.message); }
  };

  const ttlMs = () => Math.max(1, Number(env.EVENTS_REFRESH_HOURS) || 12) * 3600e3;
  const limit = () => Number(env.SERPAPI_MONTHLY_LIMIT) || 90;   // stay under the 100/month free tier

  async function refresh() {
    const t = now(), month = istMonthKey(t);
    if (state.month !== month) { state.month = month; state.calls = 0; }
    if (state.calls >= limit()) return;
    state.nextTryAt = t + 30 * 60e3;   // after any failure, wait 30 min before trying again
    const fetchPage = async (start) => {
      state.calls += 1;            // count before the request: failed calls can still use credits
      save();
      const url = new URL("https://serpapi.com/search.json");
      url.search = new URLSearchParams({
        engine: "google_events", q: "Events in Bengaluru", location: "Bengaluru, Karnataka, India",
        hl: "en", gl: "in", start: String(start), api_key: env.SERPAPI_KEY,
      });
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(10000) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) throw new Error(data?.error || `SerpApi returned HTTP ${res.status}`);
      return data.events_results || [];
    };
    try {
      const byId = new Map();
      const addPage = (rows) => rows.map((e) => parseSerpEvent(e, { areas, city, nowMs: t })).filter(Boolean)
        .forEach((e) => byId.set(e.id, e));
      const first = await fetchPage(0);
      addPage(first);
      // Google returns ~10 per page; if the page was full but too few were usable, read one more page.
      if (first.length >= 10 && byId.size < MIN_LIVE && state.calls < limit()) addPage(await fetchPage(10));
      state.items = [...byId.values()]; state.fetchedAt = t; state.nextTryAt = 0;
      save();
    } catch (err) {
      console.warn("Live events refresh failed:", err.message);   // message only; never log the URL (it has the key)
    }
  }

  function maybeRefresh() {
    const t = now();
    if (!env.SERPAPI_KEY || inflight || t < state.nextTryAt || t - state.fetchedAt < ttlMs()) return null;
    inflight = refresh().finally(() => { inflight = null; });
    return inflight;
  }

  return {
    async get() {
      load();
      const pending = maybeRefresh();
      if (pending && !state.items.length) await pending;   // first ever load waits; later loads serve the cache
      const t = now();
      const seen = new Set(), items = [];
      for (const e of [...curated, ...state.items]) {       // curated entries win over live duplicates
        const key = normTitle(e.title);
        if (seen.has(key)) continue;
        seen.add(key);
        if (new Date(e.endAt || e.startAt).getTime() <= t) continue;
        if (e.registrationDeadline && new Date(e.registrationDeadline).getTime() <= t) continue;
        items.push(e);
      }
      items.sort((a, b) => new Date(a.startAt) - new Date(b.startAt));
      return {
        checkedAt: new Date(t).toISOString(),
        updatedAt: state.fetchedAt ? new Date(state.fetchedAt).toISOString() : null,
        source: state.items.length ? "live" : "curated",
        items,
      };
    },
  };
}
