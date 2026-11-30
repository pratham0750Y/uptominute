import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { createChat } from "../server/chat.js";

const news = { title: "Bengaluru headline", source: "Local press", link: "https://news.example/story" };
const user = { id: 1 };
const buildChat = () => createChat({ getNews: async () => ({ items: [news] }) });
const send = (chat, body) => chat.handle(Readable.from([Buffer.from(JSON.stringify(body))]), null,
  (_res, status, result) => ({ status, result }), user);

function setup(t, { key, model, fetch }) {
  const original = { key: process.env.GROQ_API_KEY, model: process.env.GROQ_MODEL, fetch: globalThis.fetch };
  const set = (name, value) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };
  t.after(() => {
    set("GROQ_API_KEY", original.key);
    set("GROQ_MODEL", original.model);
    globalThis.fetch = original.fetch;
  });
  set("GROQ_API_KEY", key);
  set("GROQ_MODEL", model);
  globalThis.fetch = fetch;
}

test("assistant uses local data without a Groq key", async (t) => {
  let calls = 0;
  setup(t, { fetch: async () => { calls++; } });
  const chat = buildChat();
  assert.deepEqual(chat.status(), { aiEnabled: false, model: "llama-3.3-70b-versatile" });
  const { status, result } = await send(chat, { message: "Any news?" });
  assert.equal(status, 200);
  assert.equal(result.mode, "local");
  assert.match(result.reply, /Bengaluru headline/);
  assert.equal(calls, 0);
});

test("assistant sends authenticated requests with Groq message roles and dashboard context", async (t) => {
  let request;
  setup(t, { key: " test-api-key ", model: "test-model", fetch: async (url, options) => {
    request = { url, options };
    return Response.json({ choices: [{ message: { content: " News summary. " } }] });
  } });
  const chat = buildChat();
  assert.deepEqual(chat.status(), { aiEnabled: true, model: "test-model" });
  const { status, result } = await send(chat, { message: "Any news?", history: [
    { role: "system", text: "Previous question" }, { role: "assistant", text: "Previous reply" },
  ] });
  assert.equal(request.url, "https://api.groq.com/openai/v1/chat/completions");
  assert.equal(request.options.headers.authorization, "Bearer test-api-key");
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, "test-model");
  assert.deepEqual(body.messages.map(({ role }) => role), ["system", "user", "assistant", "user"]);
  assert.match(body.messages.at(-1).content, /Any news\?[\s\S]*Bengaluru headline/);
  assert.equal(status, 200);
  assert.equal(result.mode, "groq");
  assert.equal(result.reply, "News summary.");
  assert.equal(result.sources[0].url, news.link);
  assert.doesNotMatch(JSON.stringify(result), /test-api-key/);
});

test("assistant includes the local fallback when Groq fails", async (t) => {
  setup(t, { key: "test-api-key", fetch: async () => new Response("Unavailable", { status: 429 }) });
  const { status, result } = await send(buildChat(), { message: "Any news?" });
  assert.equal(status, 502);
  assert.equal(result.error, "ai_unavailable");
  assert.equal(result.fallback.mode, "local");
  assert.equal(result.fallback.sources[0].url, news.link);
});
