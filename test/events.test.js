import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createEvents, parseSerpDates, parseSerpEvent } from "../server/events.js";

const NOW = Date.parse("2026-12-03T06:00:00Z");
const city = { lat: 12.9716, lon: 77.5946 };
const areas = [{ name: "Indiranagar", lat: 12.9784, lon: 77.6408 }];
const raw = (over = {}) => ({
  title: "Indie Night Live",
  date: { start_date: "Dec 5", when: "Sat, Dec 5, 6 – 10 PM GMT+5:30" },
  address: ["Hard Rock Cafe", "Indiranagar, Bengaluru, Karnataka"],
  link: "https://example.com/e", ticket_info: [{ link: "https://tix.example.com/1", link_type: "tickets" }],
  venue: { name: "Hard Rock Cafe" }, ...over,
});

test("parses a single-day time range in IST", () => {
  assert.deepEqual(parseSerpDates(raw().date, NOW), { startAt: "2026-12-05T18:00:00+05:30", endAt: "2026-12-05T22:00:00+05:30" });
});
test("parses multi-day ranges and dates without times", () => {
  const r = parseSerpDates({ when: "Fri, Dec 4 – Sun, Dec 13" }, NOW);
  assert.deepEqual(r, { startAt: "2026-12-04T00:00:00+05:30", endAt: "2026-12-13T23:59:00+05:30" });
});
test("early-year dates seen in December roll to next year", () => {
  assert.equal(parseSerpDates({ start_date: "Jan 10" }, NOW).startAt.slice(0, 4), "2027");
});
test("unreadable dates are skipped", () => {
  assert.equal(parseSerpDates({ when: "Every Friday" }, NOW), null);
});
test("maps an event, matches the area, prefers ticket links, rejects unsafe URLs", () => {
  const e = parseSerpEvent(raw(), { areas, city, nowMs: NOW });
  assert.equal(e.area, "Indiranagar");
  assert.equal(e.lat, 12.9784);
  assert.equal(e.registration, "https://tix.example.com/1");
  assert.equal(e.registrationLabel, "Get tickets");
  const unknown = parseSerpEvent(raw({ address: ["Some Hall", "Hosur, Bengaluru"], venue: { name: "Some Hall" } }), { areas, city, nowMs: NOW });
  assert.equal(unknown.lat, null);   // unknown venue location is null, not the city centre
  assert.equal(unknown.lon, null);
  assert.equal(parseSerpEvent(raw({ ticket_info: [], link: "javascript:alert(1)" }), { areas, city, nowMs: NOW }), null);
});

function service(t, { fetchImpl, env = {}, curated = [] }) {
  const clock = { t: NOW };
  const file = join(mkdtempSync(join(tmpdir(), "events-")), "cache.json");
  const make = () => createEvents({ curated, areas, city, file, fetchImpl, now: () => clock.t, env: { SERPAPI_KEY: "k", ...env } });
  return { make, clock };
}
const okFetch = (calls) => async () => { calls.n++; return { ok: true, json: async () => ({ events_results: [raw()] }) }; };

test("refreshes at most once per 12 h and persists across restarts", async (t) => {
  const calls = { n: 0 };
  const { make, clock } = service(t, { fetchImpl: okFetch(calls) });
  const a = make();
  assert.equal((await a.get()).source, "live");
  await a.get();
  assert.equal(calls.n, 1);
  assert.equal((await make().get()).items.length, 1);   // "restart": loaded from disk
  assert.equal(calls.n, 1);
  clock.t += 12 * 3600e3 + 1;
  await a.get();                                        // serves cache, refreshes in background
  await new Promise((r) => setImmediate(r));
  assert.equal(calls.n, 2);
});
test("falls back to the curated list on failure and without a key", async (t) => {
  const curated = [{ title: "Curated", startAt: "2026-12-06T10:00:00+05:30", endAt: "2026-12-06T12:00:00+05:30" }];
  const failing = service(t, { curated, fetchImpl: async () => { throw new Error("down"); } }).make();
  const r = await failing.get();
  assert.equal(r.source, "curated");
  assert.equal(r.items[0].title, "Curated");
  const calls = { n: 0 };
  const noKey = service(t, { curated, env: { SERPAPI_KEY: "" }, fetchImpl: okFetch(calls) }).make();
  assert.equal((await noKey.get()).items.length, 1);
  assert.equal(calls.n, 0);
});
test("stops calling SerpApi at the monthly limit", async (t) => {
  const calls = { n: 0 };
  const { make, clock } = service(t, { env: { SERPAPI_MONTHLY_LIMIT: "2", EVENTS_REFRESH_HOURS: "1" }, fetchImpl: okFetch(calls) });
  const s = make();
  for (let i = 0; i < 5; i++) { await s.get(); clock.t += 2 * 3600e3; await new Promise((r) => setImmediate(r)); }
  assert.equal(calls.n, 2);
});
test("hides ended events and sorts by start", async (t) => {
  const curated = [
    { title: "Late", startAt: "2026-12-09T10:00:00+05:30", endAt: "2026-12-09T12:00:00+05:30" },
    { title: "Ended", startAt: "2026-12-01T10:00:00+05:30", endAt: "2026-12-02T12:00:00+05:30" },
    { title: "Ongoing", startAt: "2026-12-01T10:00:00+05:30", endAt: "2026-12-10T12:00:00+05:30" },
  ];
  const r = await service(t, { curated, env: { SERPAPI_KEY: "" }, fetchImpl: okFetch({ n: 0 }) }).make().get();
  assert.deepEqual(r.items.map((e) => e.title), ["Ongoing", "Late"]);
});

test("reads a second page when a full first page has fewer than 10 usable events", async (t) => {
  const starts = [];
  const bad = { title: "No link", date: { when: "Dec 6, 7 PM" } };
  const fetchImpl = async (url) => {
    const start = Number(new URL(url).searchParams.get("start"));
    starts.push(start);
    const rows = start === 0
      ? [raw({ title: "A" }), raw({ title: "B" }), ...Array(8).fill(bad)]
      : [raw({ title: "C" })];
    return { ok: true, json: async () => ({ events_results: rows }) };
  };
  const r = await service(t, { fetchImpl }).make().get();
  assert.deepEqual(starts, [0, 10]);
  assert.deepEqual(r.items.map((e) => e.title).sort(), ["A", "B", "C"]);
});
test("does not read a second page when the first has enough events", async (t) => {
  const starts = [];
  const fetchImpl = async (url) => {
    starts.push(Number(new URL(url).searchParams.get("start")));
    return { ok: true, json: async () => ({ events_results: Array.from({ length: 10 }, (_, i) => raw({ title: `E${i}` })) }) };
  };
  const r = await service(t, { fetchImpl }).make().get();
  assert.deepEqual(starts, [0]);
  assert.equal(r.items.length, 10);
});
