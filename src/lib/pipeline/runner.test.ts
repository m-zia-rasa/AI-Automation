import assert from "node:assert/strict";
import { test } from "node:test";
import type { LlmOutcome } from "../llm/client.ts";
import type { OrderAi } from "./order.ts";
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
  const { deps, steps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: orderPayload }, async () => aiOk);
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.deepEqual(steps.map((s) => `${s.position}:${s.name}:${s.status}`), ["1:validate:ok", "2:llm:ok"]);
  assert.equal(steps[1].detail.customer_message, "پیام ZH-1");
  assert.deepEqual(finished, [{ status: "succeeded", error: null }]);
});

test("every LLM fails: full errors kept, fixed texts used, run is 'degraded'", async () => {
  const { deps, steps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: orderPayload }, async () => aiFail);
  assert.equal(await processRun(deps, "r1"), "degraded");
  assert.deepEqual(steps.map((s) => `${s.position}:${s.name}:${s.status}`), ["1:validate:ok", "2:llm:error", "3:fallback_template:ok"]);
  assert.match(JSON.stringify(steps[1].detail), /model not found/);
  assert.match(String(steps[2].detail.customer_message), /ZH-1/);
  assert.equal(finished[0].status, "degraded");
  assert.match(finished[0].error ?? "", /404/);
});

test("test.ping has no AI step and still succeeds (the LLM is never called)", async () => {
  let called = false;
  const { deps, steps, finished } = makeDeps({ id: "r1", eventType: "test.ping", payload: {} }, async () => {
    called = true;
    return aiOk;
  });
  assert.equal(await processRun(deps, "r1"), "succeeded");
  assert.equal(called, false);
  assert.equal(steps[0].status, "skipped");
  assert.equal(finished[0].status, "succeeded");
});

test("malformed order data fails the run with a clear reason", async () => {
  const { deps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: { code: "X" } }, async () => aiOk);
  assert.equal(await processRun(deps, "r1"), "failed");
  assert.match(finished[0].error ?? "", /malformed/);
});

test("a run that was already taken is skipped without any work", async () => {
  const { deps, steps, finished } = makeDeps(null, async () => aiOk);
  assert.equal(await processRun(deps, "r1"), "skipped");
  assert.equal(steps.length + finished.length, 0);
});

test("unexpected errors never escape; the run is marked failed", async () => {
  const { deps, finished } = makeDeps({ id: "r1", eventType: "order.created", payload: orderPayload }, async () => {
    throw new Error("boom");
  });
  assert.equal(await processRun(deps, "r1"), "failed");
  assert.equal(finished[0].status, "failed");
  assert.match(finished[0].error ?? "", /boom/);
});

test("even if the database is down while reporting, nothing is thrown", async () => {
  const deps: RunnerDeps = {
    claimRun: async () => ({ id: "r1", eventType: "order.created", payload: orderPayload }),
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
