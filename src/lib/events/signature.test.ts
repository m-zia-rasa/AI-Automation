import assert from "node:assert/strict";
import { test } from "node:test";
import { sign, verifySignature } from "./signature.ts";

const secret = "test-secret";
const now = 1_800_000_000;
const ts = String(now);
const body = '{"event_id":"a1","type":"order.created","data":{}}';

test("accepts a correct signature", () => {
  const result = verifySignature({ secret, timestamp: ts, signature: sign(secret, ts, body), body, nowSeconds: now });
  assert.equal(result.ok, true);
});

test("rejects a wrong secret", () => {
  const result = verifySignature({ secret, timestamp: ts, signature: sign("other", ts, body), body, nowSeconds: now });
  assert.deepEqual(result, { ok: false, reason: "mismatch" });
});

test("rejects a changed body", () => {
  const result = verifySignature({ secret, timestamp: ts, signature: sign(secret, ts, body), body: body + " ", nowSeconds: now });
  assert.equal(result.ok, false);
});

test("rejects an old timestamp (replay) and a future one", () => {
  const old = String(now - 301);
  const future = String(now + 301);
  assert.deepEqual(verifySignature({ secret, timestamp: old, signature: sign(secret, old, body), body, nowSeconds: now }), { ok: false, reason: "stale" });
  assert.deepEqual(verifySignature({ secret, timestamp: future, signature: sign(secret, future, body), body, nowSeconds: now }), { ok: false, reason: "stale" });
});

test("accepts a timestamp inside the 5 minute window", () => {
  const t = String(now - 299);
  assert.equal(verifySignature({ secret, timestamp: t, signature: sign(secret, t, body), body, nowSeconds: now }).ok, true);
});

test("rejects missing or malformed headers", () => {
  assert.deepEqual(verifySignature({ secret, timestamp: null, signature: "v1=x", body, nowSeconds: now }), { ok: false, reason: "missing" });
  assert.deepEqual(verifySignature({ secret, timestamp: ts, signature: null, body, nowSeconds: now }), { ok: false, reason: "missing" });
  assert.deepEqual(verifySignature({ secret, timestamp: "abc", signature: "v1=x", body, nowSeconds: now }), { ok: false, reason: "bad_timestamp" });
  assert.deepEqual(verifySignature({ secret, timestamp: ts, signature: "v1=short", body, nowSeconds: now }), { ok: false, reason: "mismatch" });
});
