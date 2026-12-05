import assert from "node:assert/strict";
import { test } from "node:test";
import { handleWebhook, MAX_BODY_BYTES, type TenantRecord, type WebhookDeps } from "./handler.ts";
import { RateLimiter } from "./rate-limit.ts";
import { sign } from "./signature.ts";

const NOW = 1_800_000_000;
const TS = String(NOW);

// Fake "database" + fake decryption (the stored value is just "enc:<secret>")
function makeDeps(overrides: Partial<WebhookDeps> = {}) {
  const tenants: Record<string, TenantRecord & { secret: string }> = {
    "zeb-hazaragi": { id: "t1", slug: "zeb-hazaragi", active: true, webhookSecretEnc: "enc:secret-zeb", secret: "secret-zeb" },
    "sample-cafe": { id: "t2", slug: "sample-cafe", active: true, webhookSecretEnc: "enc:secret-cafe", secret: "secret-cafe" },
    "no-secret-shop": { id: "t3", slug: "no-secret-shop", active: true, webhookSecretEnc: null, secret: "" },
    "paused-shop": { id: "t4", slug: "paused-shop", active: false, webhookSecretEnc: "enc:secret-paused", secret: "secret-paused" },
  };
  const events = new Map<string, { id: string; tenantId: string }>();
  const runs: Array<{ tenantId: string; eventId: string }> = [];
  const deps: WebhookDeps = {
    getTenant: async (slug) => tenants[slug] ?? null,
    insertEvent: async ({ tenantId, externalId }) => {
      const key = `${tenantId}|${externalId}`;
      if (events.has(key)) return null;
      const row = { id: `e${events.size + 1}`, tenantId };
      events.set(key, row);
      return { id: row.id };
    },
    createRun: async ({ tenantId, eventId }) => {
      runs.push({ tenantId, eventId });
      return { id: `r${runs.length}` };
    },
    deleteEvent: async (eventId) => {
      for (const [k, v] of events) if (v.id === eventId) events.delete(k);
    },
    decryptSecret: (enc) => enc.replace("enc:", ""),
    limiter: new RateLimiter(100, 60_000),
    nowSeconds: () => NOW,
    ...overrides,
  };
  return { deps, events, runs };
}

function request(slug: string, secret: string, payload: unknown, extra: Partial<Parameters<typeof handleWebhook>[1]> = {}) {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  return { slug, ip: "1.2.3.4", timestamp: TS, signature: sign(secret, TS, body), contentLength: null, body, ...extra };
}

const order = { event_id: "order-1001", type: "order.created", data: { code: "ZH-1001" } };

test("valid signed event is accepted and a queued run is created", async () => {
  const { deps, runs } = makeDeps();
  const result = await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order));
  assert.equal(result.status, 202);
  assert.equal(result.body.status, "accepted");
  assert.equal(runs.length, 1);
});

test("wrong signature gets 401 and nothing is stored", async () => {
  const { deps, events, runs } = makeDeps();
  const result = await handleWebhook(deps, request("zeb-hazaragi", "wrong-secret", order));
  assert.equal(result.status, 401);
  assert.equal(events.size, 0);
  assert.equal(runs.length, 0);
});

test("old timestamp (replay) gets 401", async () => {
  const { deps } = makeDeps();
  const oldTs = String(NOW - 600);
  const body = JSON.stringify(order);
  const result = await handleWebhook(deps, { ...request("zeb-hazaragi", "secret-zeb", order), timestamp: oldTs, signature: sign("secret-zeb", oldTs, body) });
  assert.equal(result.status, 401);
});

test("same event sent twice is processed only once", async () => {
  const { deps, runs } = makeDeps();
  const first = await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order));
  const second = await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order));
  assert.equal(first.status, 202);
  assert.equal(second.status, 200);
  assert.equal(second.body.status, "duplicate");
  assert.equal(runs.length, 1);
});

test("two tenants are isolated: same event id works in both, secrets do not cross", async () => {
  const { deps, runs } = makeDeps();
  assert.equal((await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order))).status, 202);
  assert.equal((await handleWebhook(deps, request("sample-cafe", "secret-cafe", order))).status, 202);
  assert.equal(runs.length, 2);
  assert.equal((await handleWebhook(deps, request("sample-cafe", "secret-zeb", { ...order, event_id: "x2" }))).status, 401);
});

test("unknown, inactive, secret-less and badly named tenants all look the same (401)", async () => {
  const { deps } = makeDeps();
  for (const [slug, secret] of [["ghost-shop", "x"], ["paused-shop", "secret-paused"], ["no-secret-shop", "x"], ["Bad_Slug!", "x"]]) {
    const result = await handleWebhook(deps, request(slug, secret, order));
    assert.equal(result.status, 401, slug);
    assert.deepEqual(result.body, { ok: false, error: "unauthorized" });
  }
});

test("too many requests get 429 with Retry-After", async () => {
  const { deps } = makeDeps({ limiter: new RateLimiter(2, 60_000) });
  await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", { ...order, event_id: "a" }));
  await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", { ...order, event_id: "b" }));
  const third = await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", { ...order, event_id: "c" }));
  assert.equal(third.status, 429);
  assert.ok(Number(third.headers?.["retry-after"]) >= 1);
});

test("oversized body gets 413", async () => {
  const { deps } = makeDeps();
  const big = JSON.stringify({ ...order, data: { pad: "x".repeat(MAX_BODY_BYTES) } });
  assert.equal((await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", big))).status, 413);
  assert.equal((await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order, { contentLength: MAX_BODY_BYTES + 1 }))).status, 413);
});

test("signed but malformed events get 400", async () => {
  const { deps, events } = makeDeps();
  const cases: unknown[] = [
    "not json at all",
    [1, 2],
    { type: "order.created", data: {} },
    { event_id: "", type: "order.created", data: {} },
    { event_id: "x".repeat(121), type: "order.created", data: {} },
    { event_id: "ok", type: "bad type!", data: {} },
    { event_id: "ok", type: "order.created", data: [] },
    { event_id: "ok", type: "order.created" },
  ];
  for (const payload of cases) {
    const result = await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", payload));
    assert.equal(result.status, 400, JSON.stringify(payload));
  }
  assert.equal(events.size, 0);
});

test("if the run cannot be created, the event is removed so a retry works", async () => {
  let fail = true;
  const { deps, events, runs } = makeDeps({
    createRun: async ({ tenantId, eventId }) => {
      if (fail) throw new Error("database down");
      runs2.push({ tenantId, eventId });
      return { id: "r-ok" };
    },
  });
  const runs2 = runs;
  await assert.rejects(() => handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order)), /database down/);
  assert.equal(events.size, 0);
  fail = false;
  assert.equal((await handleWebhook(deps, request("zeb-hazaragi", "secret-zeb", order))).status, 202);
});
