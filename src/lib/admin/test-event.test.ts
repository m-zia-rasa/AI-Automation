import assert from "node:assert/strict";
import { test } from "node:test";
import { escapeHtml } from "./html.ts";
import { formatTime, statusClass, statusLabel } from "./format.ts";
import { buildTestEvent, generateWebhookSecret, sendTestEvent } from "./test-event.ts";
import { verifySignature } from "../events/signature.ts";

test("generated secrets are long, prefixed and different each time", () => {
  const a = generateWebhookSecret();
  const b = generateWebhookSecret();
  assert.match(a, /^whsec_[A-Za-z0-9_-]{43}$/);
  assert.notEqual(a, b);
});

test("test events have a unique id and the shape the webhook expects", () => {
  const event = buildTestEvent(1_800_000_000_000, "abcd1234");
  assert.deepEqual(event, { event_id: "test-1800000000000-abcd1234", type: "test.ping", data: { note: "admin test event" } });
});

test("test event is signed so the real webhook check accepts it", async () => {
  let seen: { url: string; headers: Record<string, string>; body: string } | null = null;
  const fakeFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen = { url: String(input), headers: init?.headers as Record<string, string>, body: String(init?.body) };
    return Response.json({ ok: true, status: "accepted" }, { status: 202 });
  }) as typeof fetch;
  const nowMs = 1_800_000_000_000;
  const result = await sendTestEvent({ origin: "https://svc.example.app", slug: "zeb-hazaragi", secret: "whsec_x", fetchImpl: fakeFetch, nowMs });
  assert.equal(result.status, 202);
  assert.ok(seen);
  const call = seen as { url: string; headers: Record<string, string>; body: string };
  assert.equal(call.url, "https://svc.example.app/api/webhooks/zeb-hazaragi");
  const verdict = verifySignature({
    secret: "whsec_x",
    timestamp: call.headers["x-rasa-timestamp"],
    signature: call.headers["x-rasa-signature"],
    body: call.body,
    nowSeconds: Math.floor(nowMs / 1000),
  });
  assert.equal(verdict.ok, true);
});

test("html escaping stops injected markup", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a('b')">&`), "&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;");
});

test("time and status helpers", () => {
  assert.equal(formatTime(null), "—");
  assert.equal(formatTime("not a date"), "—");
  assert.equal(formatTime("2026-12-05T10:00:00Z"), "05/12/2026, 14:30");
  assert.equal(statusLabel("succeeded"), "موفق");
  assert.equal(statusLabel("weird"), "weird");
  assert.ok(statusClass("failed").includes("crimson"));
});

test("fake order test event has the exact shape the AI step needs", async () => {
  const { buildTestOrderEvent } = await import("./test-event.ts");
  const { parseOrderData } = await import("../pipeline/order.ts");
  const event = buildTestOrderEvent(1_800_000_000_000, "abc123");
  assert.equal(event.type, "order.created");
  assert.ok(parseOrderData(event.data));
  assert.match(event.event_id, /^test-order-/);
});
