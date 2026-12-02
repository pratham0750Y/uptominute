import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";
import { createChat } from "../server/chat.js";
import { parseEnv } from "../server/env.js";

const news = { title: "Bengaluru headline", source: "Local press", link: "https://news.example/story" };
const user = { id: 1 };
const buildChat = () => createChat({ getNews: async () => ({ items: [news] }) });
const send = (chat, body) => chat.handle(Readable.from([Buffer.from(JSON.stringify(body))]), null,
  (_res, status, result) => ({ status, result }), user);

function setup(t, { key, model, fetch }) {
  const original = {
    key: process.env.GROQ_API_KEY,
    altKey: process.env.GROQ_KEY,
    model: process.env.GROQ_MODEL,
    fetch: globalThis.fetch,
  };
  const set = (name, value) => { if (value === undefined) delete process.env[name]; else process.env[name] = value; };
  t.after(() => {
    set("GROQ_API_KEY", original.key);
    set("GROQ_KEY", original.altKey);
    set("GROQ_MODEL", original.model);
    globalThis.fetch = original.fetch;
  });
  set("GROQ_API_KEY", key);
  set("GROQ_KEY", undefined);
  set("GROQ_MODEL", model);
  globalThis.fetch = fetch;
}

test("assistant uses local data without a Groq key", async (t) => {
  let calls = 0;
  setup(t, { fetch: async () => { calls++; } });
  const chat = buildChat();
  assert.deepEqual(chat.status(), { aiEnabled: false, model: "openai/gpt-oss-120b" });
  const { status, result } = await send(chat, { message: "Any news?" });
  assert.equal(status, 200);
  assert.equal(result.mode, "local");
  assert.match(result.reply, /Bengaluru headline/);
  assert.equal(calls, 0);
});

test("assistant sends authenticated requests with Groq message roles and dashboard context", async (t) => {
  let request;
  setup(t, { key: ' "Bearer test-api-key" ', model: "test-model", fetch: async (url, options) => {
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
  assert.ok(request.options.headers["user-agent"]);
  const body = JSON.parse(request.options.body);
  assert.equal(body.model, "test-model");
  assert.equal(body.max_completion_tokens, 2048);
  assert.deepEqual(body.messages.map(({ role }) => role), ["system", "user", "assistant", "user"]);
  assert.match(body.messages.at(-1).content, /Any news\?[\s\S]*Bengaluru headline/);
  assert.equal(status, 200);
  assert.equal(result.mode, "groq");
  assert.equal(result.reply, "News summary.");
  assert.equal(result.sources[0].url, news.link);
  assert.doesNotMatch(JSON.stringify(result), /test-api-key/);
});

test("assistant strips reasoning tags and retries with fallback model when primary Groq model fails", async (t) => {
  const modelsTried = [];
  setup(t, { key: "test-api-key", model: "openai/gpt-oss-120b", fetch: async (_url, options) => {
    const body = JSON.parse(options.body);
    modelsTried.push(body.model);
    if (body.model === "openai/gpt-oss-120b") {
      return Response.json({ error: { message: "Model unavailable" } }, { status: 400 });
    }
    return Response.json({ choices: [{ message: { content: "<think>internal reasoning</think>\nBengaluru news is ready." } }] });
  } });
  const { status, result } = await send(buildChat(), { message: "Any news?" });
  assert.equal(status, 200);
  assert.deepEqual(modelsTried, ["openai/gpt-oss-120b", "llama-3.1-8b-instant"]);
  assert.equal(result.reply, "Bengaluru news is ready.");
});

test("assistant asks the Groq directory for a served model when configured models are retired", async (t) => {
  const calls = [];
  setup(t, { key: "test-api-key", fetch: async (url, options) => {
    calls.push({ url, options });
    if (String(url).endsWith("/models")) {
      return Response.json({ data: [{ id: "retired-model" }, { id: "openai/gpt-oss-20b" }] });
    }
    const body = JSON.parse(options.body);
    return body.model === "openai/gpt-oss-20b"
      ? Response.json({ choices: [{ message: { content: "Directory fallback worked." } }] })
      : Response.json({ error: { message: "Model decommissioned", code: "model_decommissioned" } }, { status: 404 });
  } });
  const { status, result } = await send(buildChat(), { message: "Any news?" });
  assert.equal(status, 200);
  assert.equal(result.mode, "groq");
  assert.equal(result.reply, "Directory fallback worked.");
  const triedModels = calls.filter((c) => !String(c.url).endsWith("/models")).map((c) => JSON.parse(c.options.body).model);
  assert.ok(triedModels.includes("openai/gpt-oss-20b"));
});

test("assistant includes the local fallback when Groq fails", async (t) => {
  setup(t, { key: "test-api-key", fetch: async () => new Response("Unavailable", { status: 429 }) });
  const { status, result } = await send(buildChat(), { message: "Any news?" });
  assert.equal(status, 502);
  assert.equal(result.error, "ai_unavailable");
  assert.equal(result.fallback.mode, "local");
  assert.equal(result.fallback.sources[0].url, news.link);
});

test("env parser handles BOM, export prefix, quotes, and inline comments", () => {
  const parsed = parseEnv('\uFEFFexport GROQ_API_KEY="gsk_live_123" # comment\nGROQ_MODEL=llama-3.3-70b-versatile # model');
  assert.equal(parsed.GROQ_API_KEY, "gsk_live_123");
  assert.equal(parsed.GROQ_MODEL, "llama-3.3-70b-versatile");
});
