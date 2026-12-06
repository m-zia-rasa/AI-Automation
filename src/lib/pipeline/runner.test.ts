import assert from "node:assert/strict";
import { test } from "node:test";
import type { LlmOutcome } from "../llm/client.ts";
import type { OrderAi } from "./order.ts";
import type { ChannelResult, NotifyInput } from "../notify/types.ts";
import { MAX_ATTEMPTS, pickRetryCandidates, type RetryRow } from "./db.ts";
import { processRun, type ClaimedRun, type RunnerDeps, type StepRecord } from "./runner.ts";

const orderPayload = {
  code: "ZH-1",
  total_afn: 5800,
  city: "Kabul",
  language: "fa",
  customer: { first_name: "Ali", phone_masked: "0799•••456" },
  items: [{ product: "Dress", color: "Red", size: "S", qty: 1, unit_price_afn: 5800 }],
};

function makeDeps(run: ClaimedRun | null, generate: RunnerDeps["generate"]) {
  const steps: StepRecord[] = [];
  const finished: Array<{ status: string; error: string | null }> = [];
  const deps: RunnerDeps = {
    claimRun: async () => run,
    recordStep: async (_id, step) => {
      steps.push(step);
    },
    finishRun: async (_id, result) => {
      finished.push(result);
    },
    generate,
  };
  return { deps, steps, finished };
}

const aiOk: LlmOutcome<OrderAi> = {
  ok: true,
  value: { adminSummary: "خلاصه", customerMessage: "پیام ZH-1" },
  provider: "gemini",
  model: "m1",
  attempts: [{ provider: "gemini", model: "m1", ok: true, status: 200, ms: 5, error: null }],
};
const aiFail: LlmOutcome<OrderAi> = {
  ok: false,
  attempts: [{ provider: "gemini", model: "m1", ok: false, status: 404, ms: 5, error: "HTTP 404 model not found" }],
};

test("order + working AI: validate and llm steps, run succeeded, texts stored", async () => {
  const { deps, steps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: orderPayload, tenantId: "t1", tenantName: "Shop", settings: {} }, async () => aiOk);
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.deepEqual(steps.map((s) => `${s.position}:${s.name}:${s.status}`), ["1:validate:ok", "2:llm:ok"]);
  assert.equal(steps[1].detail.customer_message, "پیام ZH-1");
  assert.deepEqual(finished, [{ status: "succeeded", error: null }]);
});

test("every LLM fails: full errors kept, fixed texts used, run is 'degraded'", async () => {
  const { deps, steps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: orderPayload, tenantId: "t1", tenantName: "Shop", settings: {} }, async () => aiFail);
  assert.equal(await processRun(deps, "r1"), "degraded");
  assert.deepEqual(steps.map((s) => `${s.position}:${s.name}:${s.status}`), ["1:validate:ok", "2:llm:error", "3:fallback_template:ok"]);
  assert.match(JSON.stringify(steps[1].detail), /model not found/);
  assert.match(String(steps[2].detail.customer_message), /ZH-1/);
  assert.equal(finished[0].status, "degraded");
  assert.match(finished[0].error ?? "", /404/);
});

test("test.ping has no AI step and still succeeds (the LLM is never called)", async () => {
  let called = false;
  const { deps, steps, finished } = makeDeps({ id: "r1", eventType: "test.ping", payload: {}, tenantId: "t1", tenantName: "Shop", settings: {} }, async () => {
    called = true;
    return aiOk;
  });
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.equal(called, false);
  assert.equal(steps[0].status, "skipped");
  assert.equal(finished[0].status, "succeeded");
});

test("malformed order data fails the run with a clear reason", async () => {
  const { deps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: { code: "X" }, tenantId: "t1", tenantName: "Shop", settings: {} }, async () => aiOk);
  assert.equal(await processRun(deps, "r1"), "failed");
  assert.match(finished[0].error ?? "", /malformed/);
});

test("a run that was already taken is skipped without any work", async () => {
  const { deps, steps, finished } = makeDeps(null, async () => aiOk);
  assert.equal(await processRun(deps, "r1"), "skipped");
  assert.equal(steps.length + finished.length, 0);
});

test("unexpected errors never escape; the run is marked failed", async () => {
  const { deps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: orderPayload, tenantId: "t1", tenantName: "Shop", settings: {} }, async () => {
    throw new Error("boom");
  });
  assert.equal(await processRun(deps, "r1"), "failed");
  assert.equal(finished[0].status, "failed");
  assert.match(finished[0].error ?? "", /boom/);
});

test("even if the database is down while reporting, nothing is thrown", async () => {
  const deps: RunnerDeps = {
    claimRun: async () => ({ id: "r1", eventType: "order.created", payload: orderPayload, tenantId: "t1", tenantName: "Shop", settings: {} }),
    recordStep: async () => {
      throw new Error("db down");
    },
    finishRun: async () => {
      throw new Error("db down");
    },
    generate: async () => aiOk,
  };
  assert.equal(await processRun(deps, "r1"), "failed");
});

// ---------- notification step ----------
function withNotify(run: ClaimedRun, notify: RunnerDeps["notify"], generate: RunnerDeps["generate"] = async () => aiOk) {
  const made = makeDeps(run, generate);
  made.deps.notify = notify;
  return made;
}
const orderRun: ClaimedRun = { id: "r1", eventType: "order.created", payload: orderPayload, tenantId: "t1", tenantName: "Shop", settings: {} };

test("notify: sent -> step 'ok' at position 3, run stays succeeded", async () => {
  let seen: NotifyInput | null = null;
  const { deps, steps, finished } = withNotify(orderRun, async (input) => {
    seen = input;
    return [{ channel: "telegram", status: "sent", error: null }];
  });
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.deepEqual(steps.map((s) => `${s.position}:${s.name}:${s.status}`), ["1:validate:ok", "2:llm:ok", "3:notify:ok"]);
  assert.equal(finished[0].status, "succeeded");
  const input = seen as NotifyInput | null;
  assert.equal(input?.kind, "order");
  assert.equal(input?.order?.code, "ZH-1");
  assert.equal(input?.tenantName, "Shop");
});

test("notify: a failed channel is shown as an error step but never changes the run status", async () => {
  const results: ChannelResult[] = [{ channel: "telegram", status: "failed", error: "HTTP 400 chat not found" }, { channel: "email", status: "sent", error: null }];
  const { deps, steps, finished } = withNotify(orderRun, async () => results);
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.equal(steps[2].status, "error");
  assert.match(JSON.stringify(steps[2].detail), /chat not found/);
  assert.equal(finished[0].status, "succeeded");
});

test("notify: no channel switched on -> step 'skipped' with a clear note", async () => {
  const { deps, steps } = withNotify(orderRun, async () => []);
  await processRun(deps, "r1");
  assert.equal(steps[2].status, "skipped");
  assert.match(JSON.stringify(steps[2].detail), /no notification channel/);
});

test("notify: if the notifier itself crashes, the run still finishes normally", async () => {
  const { deps, steps, finished } = withNotify(orderRun, async () => {
    throw new Error("notifier crashed");
  });
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.equal(steps[2].status, "error");
  assert.equal(finished[0].status, "succeeded");
});

test("notify: after the fixed-text fallback it is step 4 and says the texts are fixed", async () => {
  let seen: NotifyInput | null = null;
  const { deps, steps } = withNotify(orderRun, async (input) => { seen = input; return []; }, async () => aiFail);
  assert.equal(await processRun(deps, "r1"), "degraded");
  assert.deepEqual(steps.map((s) => s.position), [1, 2, 3, 4]);
  assert.equal(steps[3].name, "notify");
  assert.equal((seen as NotifyInput | null)?.usedFallback, true);
});

test("notify: not called for test events; malformed orders send a 'failed' alert", async () => {
  let calls = 0;
  const ping = withNotify({ ...orderRun, eventType: "test.ping", payload: {} }, async () => { calls++; return []; });
  await processRun(ping.deps, "r1");
  assert.equal(calls, 0);
  let kind = "";
  const bad = withNotify({ ...orderRun, payload: { code: "X" } }, async (input) => { kind = input.kind; return []; });
  assert.equal(await processRun(bad.deps, "r1"), "failed");
  assert.equal(kind, "failed");
});

// ---------- daily retry selection ----------
const NOW = new Date("2026-12-06T12:00:00Z").getTime();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const row = (id: string, status: string, attempt: number, event: string, minutesAgo: number): RetryRow => ({ id, status, attempt, event_id: event, started_at: ago(minutesAgo) });

test("retry: stuck queued/running runs are processed in place; failed/degraded get a new attempt", () => {
  const picked = pickRetryCandidates(
    [
      row("a", "queued", 1, "e1", 30),
      row("b", "running", 1, "e2", 30),
      row("c", "failed", 1, "e3", 600),
      row("d", "degraded", 2, "e4", 300),
      row("ok", "succeeded", 1, "e5", 900),
    ],
    NOW,
  );
  assert.deepEqual(picked, [
    { id: "c", mode: "rerun" },
    { id: "d", mode: "rerun" },
    { id: "a", mode: "process" },
    { id: "b", mode: "process" },
  ]);
});

test("retry: fresh runs are left alone, attempts stop at the limit, only the latest attempt counts", () => {
  const picked = pickRetryCandidates(
    [
      row("fresh-q", "queued", 1, "e1", 2),
      row("fresh-r", "running", 1, "e2", 3),
      row("max", "failed", MAX_ATTEMPTS, "e3", 500),
      row("old-fail", "failed", 1, "e4", 700),
      row("new-ok", "succeeded", 2, "e4", 600),
    ],
    NOW,
  );
  assert.deepEqual(picked, []);
});
