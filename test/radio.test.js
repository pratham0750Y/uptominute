import assert from "node:assert/strict";
import test from "node:test";
import { createRadio } from "../server/radio.js";
import { wireRadio } from "../client/radio.js";

const station = { name: "Radio City", freq: "91.1", match: ["radio city"], site: "https://radio.example" };
const primary = "https://radio.example/live.mp3";
const alternate = "https://radio.example/backup";
const localRow = { name: "Bengaluru RadioCity", url_resolved: primary };

test("radio switches mirrors and prefers deduplicated, direct HTTPS Bengaluru streams", async () => {
  const hosts = new Set();
  const getRadio = createRadio({ stations: [station], fetchImpl: async (url) => {
    const { hostname } = new URL(url);
    hosts.add(hostname);
    if (hostname.startsWith("de1")) return new Response("Unavailable", { status: 503 });
    return Response.json([
      null,
      { name: "Radio City Mumbai", url_resolved: "https://radio.example/other.mp3" },
      { name: "Radio City", state: "Karnataka", url_resolved: "http://radio.example/backup", url: alternate },
      { name: "Radio City Bangalore", url_resolved: "http://radio.example/insecure" },
      { name: "Radio City Bangalore", url_resolved: "https://radio.example/live.m3u8?token=abc" },
      { name: "Radio City Bengaluru", url_resolved: "https://radio.example/hls", hls: 1 },
      localRow, localRow,
    ]);
  } });
  const result = await getRadio();
  assert.deepEqual([...hosts], ["de1.api.radio-browser.info", "nl1.api.radio-browser.info"]);
  assert.equal(result.stations[0].stream, primary);
  assert.deepEqual(result.stations[0].alternates, [alternate]);
  assert.equal(result.stations[0].site, station.site);
});

test("radio keeps a cached list when mirrors fail and returns station websites on a cold outage", async () => {
  let calls = 0, time = 1000, online = true;
  const deps = { stations: [station], now: () => time, fetchImpl: async () => {
    calls++;
    if (!online) throw new Error("offline");
    return Response.json([localRow]);
  } };
  const getRadio = createRadio(deps);
  const [first, second] = await Promise.all([getRadio(), getRadio()]);
  assert.strictEqual(first, second);
  assert.equal(calls, 5);

  time += 60 * 60e3;
  online = false;
  const stale = await getRadio();
  assert.equal(stale.stale, true);
  assert.equal(stale.directoryUnavailable, true);
  assert.equal(stale.stations[0].stream, primary);
  assert.equal(await getRadio(), stale);
  assert.equal(calls, 15);

  const cold = await createRadio(deps)();
  assert.equal(cold.directoryUnavailable, true);
  assert.equal(cold.stations[0].stream, null);
  assert.equal(cold.stations[0].site, station.site);
});

test("radio starts playback before the click handler returns and retries on failure", async () => {
  const played = [];
  const player = { isConnected: true, play() {
    played.push(this.src);
    return this.src === primary ? Promise.reject(new Error("broken")) : Promise.resolve();
  } };
  const status = {};
  const button = { dataset: { station: station.name, streams: JSON.stringify([primary, alternate]) } };
  wireRadio(player, status, [button]);
  button.onclick();
  assert.deepEqual(played, [primary]);
  await Promise.resolve();
  assert.deepEqual(played, [primary, alternate]);
  player.onplaying();
  assert.equal(status.textContent, "Playing Radio City");
});

test("radio asks for a manual play gesture when the browser blocks autoplay", async () => {
  const played = [];
  const player = { isConnected: true, play() {
    played.push(this.src);
    return Promise.reject(new DOMException("Blocked", "NotAllowedError"));
  } };
  const status = {};
  const button = { dataset: { station: station.name, streams: JSON.stringify([primary, alternate]) } };
  wireRadio(player, status, [button]);
  button.onclick();
  await Promise.resolve();
  assert.deepEqual(played, [primary]);
  assert.match(status.textContent, /press Play on the audio controls/);
});
