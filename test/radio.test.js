import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { PassThrough } from "node:stream";
import test from "node:test";
import { createRadio, isPrivateIp, proxyStreamPath } from "../server/radio.js";
import { wireRadio } from "../client/radio.js";

const station = { name: "Radio City", freq: "91.1", match: ["radio city"] };
const primary = "https://radio.example/live.mp3";
const insecure = "http://radio.example/blr.mp3";
const alternate = "https://radio.example/backup";
const hlsStream = "https://radio.example/live.m3u8?token=abc";
const localRow = { name: "Bengaluru RadioCity", url_resolved: primary };

function mockRes() {
  const out = new PassThrough();
  const chunks = [];
  out.statusCode = 200;
  out.headers = {};
  out.headersSent = false;
  out.writeHead = (code, headers = {}) => {
    out.statusCode = code;
    out.headers = headers;
    out.headersSent = true;
    return out;
  };
  out.on("data", (c) => chunks.push(Buffer.from(c)));
  out.bodyText = () => Buffer.concat(chunks).toString("utf8");
  return out;
}

test("radio switches mirrors, proxies in-website streams including HTTP/HLS, and excludes external site links", async () => {
  const hosts = new Set();
  const getRadio = createRadio({ stations: [station], fetchImpl: async (url) => {
    const { hostname } = new URL(url);
    hosts.add(hostname);
    if (hostname.startsWith("de1")) return new Response("Unavailable", { status: 503 });
    return Response.json([
      null,
      { name: "Radio City Mumbai", url_resolved: "https://radio.example/other.mp3" },
      { name: "Radio City", state: "Karnataka", url_resolved: "http://radio.example/backup", url: alternate },
      { name: "Radio City Bangalore", url_resolved: insecure },
      { name: "Radio City Bangalore", url_resolved: hlsStream, hls: 1 },
      localRow, localRow,
    ]);
  } });
  const result = await getRadio();
  assert.deepEqual([...hosts], ["de1.api.radio-browser.info", "fi1.api.radio-browser.info"]);
  const st = result.stations[0];
  assert.equal(st.site, undefined);
  assert.equal(st.stream, proxyStreamPath(primary));
  assert.ok(st.alternates.includes(primary));
  assert.ok(st.alternates.includes(proxyStreamPath(insecure)));
  assert.ok(st.alternates.includes(proxyStreamPath(hlsStream, true)));
  assert.ok(!JSON.stringify(st).includes("other.mp3"));
});

test("radio keeps a cached list when mirrors fail and handles cold outages without external links", async () => {
  let calls = 0, time = 1000, online = true;
  const deps = { stations: [station], now: () => time, fetchImpl: async () => {
    calls++;
    if (!online) throw new Error("offline");
    return Response.json([localRow]);
  } };
  const getRadio = createRadio(deps);
  const [first, second] = await Promise.all([getRadio(), getRadio()]);
  assert.strictEqual(first, second);
  const firstCalls = calls;
  assert.ok(firstCalls > 0);

  time += 60 * 60e3;
  online = false;
  const stale = await getRadio();
  assert.equal(stale.stale, true);
  assert.equal(stale.directoryUnavailable, true);
  assert.equal(stale.stations[0].stream, proxyStreamPath(primary));
  assert.equal(await getRadio(), stale);

  const cold = await createRadio(deps)();
  assert.equal(cold.directoryUnavailable, true);
  assert.equal(cold.stations[0].stream, null);
  assert.equal(cold.stations[0].site, undefined);
});

test("radio stream proxy pipes audio, resolves playlists, rewrites HLS manifests, and blocks SSRF", async () => {
  assert.equal(isPrivateIp("127.0.0.1"), true);
  assert.equal(isPrivateIp("10.0.0.5"), true);
  assert.equal(isPrivateIp("169.254.169.254"), true);
  assert.equal(isPrivateIp("93.184.216.34"), false);

  const plsUrl = "http://radio.example/listen.pls";
  const m3u8Url = "http://radio.example/live/master.m3u8";
  const getRadio = createRadio({
    stations: [station],
    lookupImpl: async () => [{ address: "93.184.216.34", family: 4 }],
    fetchImpl: async (url) => {
      if (url.includes("radio-browser.info")) {
        return Response.json([
          { name: "Radio City Bengaluru", url_resolved: plsUrl },
          { name: "Radio City Bengaluru HLS", url_resolved: m3u8Url, hls: 1 },
        ]);
      }
      if (url === plsUrl) {
        return new Response("[playlist]\nNumberOfEntries=1\nFile1=http://radio.example/audio.aac\n", {
          headers: { "content-type": "audio/x-scpls" },
        });
      }
      if (url === "http://radio.example/audio.aac") {
        return new Response("AACDATA", { headers: { "content-type": "audio/aacp" } });
      }
      if (url === m3u8Url) {
        return new Response("#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:4\nseg1.ts\n", {
          headers: { "content-type": "application/vnd.apple.mpegurl" },
        });
      }
      if (url === "http://radio.example/live/seg1.ts") {
        return new Response("TSDATA", { headers: { "content-type": "video/mp2t" } });
      }
      return new Response("Not found", { status: 404 });
    },
  });

  await getRadio();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };

  // Rejects unapproved or private URLs
  const forbiddenRes = mockRes();
  await getRadio.stream(new EventEmitter(), forbiddenRes, "https://evil.example/stream.mp3", json);
  assert.equal(forbiddenRes.statusCode, 403);

  const privateRes = mockRes();
  await getRadio.stream(new EventEmitter(), privateRes, "http://127.0.0.1:8000/stream", json);
  assert.equal(privateRes.statusCode, 400);

  // Resolves .pls playlist to AAC stream
  const audioRes = mockRes();
  const doneAudio = new Promise((r) => audioRes.on("finish", r));
  await getRadio.stream(new EventEmitter(), audioRes, plsUrl, json);
  await doneAudio;
  assert.equal(audioRes.statusCode, 200);
  assert.equal(audioRes.headers["content-type"], "audio/aac");
  assert.equal(audioRes.bodyText(), "AACDATA");

  // Rewrites HLS manifest and allows proxied segment requests
  const hlsRes = mockRes();
  await getRadio.stream(new EventEmitter(), hlsRes, m3u8Url, json);
  assert.equal(hlsRes.statusCode, 200);
  const manifest = hlsRes.bodyText();
  const expectedSegPath = proxyStreamPath("http://radio.example/live/seg1.ts", false);
  assert.ok(manifest.includes(expectedSegPath));

  const segRes = mockRes();
  const doneSeg = new Promise((r) => segRes.on("finish", r));
  await getRadio.stream(new EventEmitter(), segRes, "http://radio.example/live/seg1.ts", json);
  await doneSeg;
  assert.equal(segRes.statusCode, 200);
  assert.equal(segRes.bodyText(), "TSDATA");
});

test("radio starts playback before the click handler returns, toggles stop, and retries in-page on failure", async () => {
  const played = [];
  const player = { paused: true, isConnected: true, pause() { this.paused = true; }, play() {
    played.push(this.src);
    if (this.src === primary) return Promise.reject(new Error("broken"));
    this.paused = false;
    return Promise.resolve();
  } };
  const status = {};
  const button = { textContent: "Play", dataset: { station: station.name, streams: JSON.stringify([primary, alternate]) } };
  wireRadio(player, status, [button]);
  button.onclick();
  assert.deepEqual(played, [primary]);
  await Promise.resolve();
  assert.deepEqual(played, [primary, alternate]);
  player.onplaying();
  assert.equal(status.textContent, "Playing Radio City");
  assert.equal(button.textContent, "Stop");

  // Clicking again stops in-page playback
  button.onclick();
  assert.equal(button.textContent, "Play");
  assert.equal(status.textContent, "Stopped Radio City");
});

test("radio asks for a manual play gesture when the browser blocks autoplay and never links externally", async () => {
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

  const appSource = readFileSync(new URL("../client/app.js", import.meta.url), "utf8");
  const radioClientSource = readFileSync(new URL("../client/radio.js", import.meta.url), "utf8");
  assert.doesNotMatch(appSource, /Station website/i);
  assert.doesNotMatch(radioClientSource, /station website/i);
});
