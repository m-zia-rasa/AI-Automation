import assert from "node:assert/strict";
import { test } from "node:test";
import { generateJson, type LlmEnv } from "./client.ts";

const req = { system: "s", user: "u" };
const parseJson = (text: string) => {
  const data = JSON.parse(text) as { ok?: boolean };
  if (!data.ok) throw new Error("ok is not true");
  return data;
};

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>;
function fakeFetch(handler: Handler) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return handler(String(input), init ?? {});
  }) as typeof fetch;
  return { impl, calls };
}

const geminiOk = (text: string) => Response.json({ candidates: [{ content: { parts: [{ text }] } }] });
const env = (extra: LlmEnv = {}): LlmEnv => ({ GEMINI_API_KEY: "gem-key-123456", GEMINI_MODELS: "m-old,m-new", ...extra });

test("first Gemini model works: one attempt, key sent in a header (not in the URL)", async () => {
  const { impl, calls } = fakeFetch(() => geminiOk('{"ok":true}'));
  const result = await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory: {} });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 1);
  assert.ok(!calls[0].url.includes("gem-key-123456"));
  assert.equal((calls[0].init.headers as Record<string, string>)["x-goog-api-key"], "gem-key-123456");
  assert.ok(calls[0].url.includes("/models/m-old:generateContent"));
});

test("retired model name (404) is skipped and the next one is used; full error is recorded", async () => {
  const { impl } = fakeFetch((url) => (url.includes("m-old") ? new Response('{"error":{"message":"model not found for gem-key-123456"}}', { status: 404 }) : geminiOk('{"ok":true}')));
  const memory = {};
  const result = await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.model, "m-new");
  assert.equal(result.attempts.length, 2);
  assert.equal(result.attempts[0].status, 404);
  assert.match(result.attempts[0].error ?? "", /model not found/);
  assert.ok(!(result.attempts[0].error ?? "").includes("gem-key-123456"), "the key must be hidden in recorded errors");
  assert.deepEqual(memory, { gemini: "m-new" });
});

test("a model that worked before is tried first next time", async () => {
  const { impl, calls } = fakeFetch(() => geminiOk('{"ok":true}'));
  await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory: { gemini: "m-new" } });
  assert.ok(calls[0].url.includes("m-new"));
});

test("thought parts are ignored", async () => {
  const { impl } = fakeFetch(() => Response.json({ candidates: [{ content: { parts: [{ text: "thinking...", thought: true }, { text: '{"ok":true}' }] } }] }));
  const result = await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory: {} });
  assert.equal(result.ok, true);
});

test("unusable answers (bad JSON / failed validation) move on to the next model", async () => {
  let n = 0;
  const { impl } = fakeFetch(() => geminiOk(++n === 1 ? "not json" : '{"ok":true}'));
  const result = await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory: {} });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.attempts.length, 2);
  assert.match(result.attempts[0].error ?? "", /unusable answer/);
});

test("Gemini fully down: Groq answers", async () => {
  const { impl, calls } = fakeFetch((url) =>
    url.includes("groq.com") ? Response.json({ choices: [{ message: { content: '{"ok":true}' } }] }) : new Response("quota", { status: 429 }),
  );
  const result = await generateJson(req, parseJson, { env: env({ GROQ_API_KEY: "groq-key-123456", GROQ_MODELS: "g1" }), fetchImpl: impl, memory: {} });
  assert.ok(result.ok);
  if (!result.ok) return;
  assert.equal(result.provider, "groq");
  assert.equal(result.attempts.length, 3);
  const groqCall = calls[calls.length - 1];
  assert.equal((groqCall.init.headers as Record<string, string>).authorization, "Bearer groq-key-123456");
});

test("Groq is optional: with only a Gemini key, Groq is never called", async () => {
  const { impl, calls } = fakeFetch(() => new Response("down", { status: 503 }));
  const result = await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory: {} });
  assert.equal(result.ok, false);
  assert.ok(calls.every((c) => c.url.includes("generativelanguage")));
  assert.equal(result.attempts.length, 2);
});

test("network errors and timeouts are recorded, not thrown", async () => {
  const { impl } = fakeFetch(() => {
    throw new DOMException("The operation timed out", "TimeoutError");
  });
  const result = await generateJson(req, parseJson, { env: env(), fetchImpl: impl, memory: {} });
  assert.equal(result.ok, false);
  assert.match(result.attempts[0].error ?? "", /TimeoutError/);
});

test("no API key at all gives a clear error without any request", async () => {
  const { impl, calls } = fakeFetch(() => geminiOk("{}"));
  const result = await generateJson(req, parseJson, { env: {}, fetchImpl: impl, memory: {} });
  assert.equal(result.ok, false);
  assert.equal(calls.length, 0);
  assert.match(result.attempts[0].error ?? "", /no API key/);
});

test("time budget stops further attempts", async () => {
  const { impl } = fakeFetch(() => new Response("x", { status: 500 }));
  const result = await generateJson(req, parseJson, { env: env({ GEMINI_MODELS: "a,b,c" }), fetchImpl: impl, memory: {}, budgetMs: -1 });
  assert.equal(result.ok, false);
  assert.match(result.attempts[0].error ?? "", /time budget/);
});
