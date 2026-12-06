import type { Attempt, LlmOutcome } from "../llm/client.ts";
import type { ChannelResult, NotifyInput } from "../notify/types.ts";
import { fallbackOutput, parseOrderData, type OrderAi, type OrderData } from "./order.ts";

export interface ClaimedRun {
  id: string;
  eventType: string;
  payload: unknown;
  tenantId: string;
  tenantName: string;
  settings: unknown;
}

export interface StepRecord {
  position: number;
  name: string;
  status: "ok" | "error" | "skipped";
  detail: Record<string, unknown>;
  durationMs: number;
}

export interface RunnerDeps {
  /** Takes the run for processing; null when it is missing, finished or being processed already. */
  claimRun(runId: string): Promise<ClaimedRun | null>;
  recordStep(runId: string, step: StepRecord): Promise<void>;
  finishRun(runId: string, result: { status: "succeeded" | "degraded" | "failed"; error: string | null }): Promise<void>;
  generate(order: OrderData): Promise<LlmOutcome<OrderAi>>;
  /** Tells the shop admin (Telegram / e-mail). Optional; a failure here never changes the run's status. */
  notify?(input: NotifyInput): Promise<ChannelResult[]>;
  nowMs?: () => number;
}

export type RunnerResult = "skipped" | "succeeded" | "degraded" | "failed";

function summariseAttempts(attempts: Attempt[]): string {
  return attempts.map((a) => `${a.provider}:${a.model} ${a.ok ? "ok" : (a.error ?? "failed")}`).join(" | ").slice(0, 480);
}

async function notifyStep(
  deps: RunnerDeps,
  runId: string,
  position: number,
  input: NotifyInput,
  now: () => number,
): Promise<void> {
  if (!deps.notify) return;
  const t0 = now();
  try {
    const results = await deps.notify(input);
    const failed = results.some((r) => r.status === "failed");
    const sent = results.some((r) => r.status === "sent");
    await deps.recordStep(runId, {
      position,
      name: "notify",
      status: failed ? "error" : sent ? "ok" : "skipped",
      detail: results.length === 0 ? { channels: [], note: "no notification channel is switched on for this tenant" } : { channels: results },
      durationMs: now() - t0,
    });
  } catch (error) {
    try {
      await deps.recordStep(runId, { position, name: "notify", status: "error", detail: { error: String(error).slice(0, 300) }, durationMs: now() - t0 });
    } catch {
      // nothing more can be recorded
    }
  }
}

/** Never throws. Every outcome is written to the run and its steps. */
export async function processRun(deps: RunnerDeps, runId: string): Promise<RunnerResult> {
  const now = deps.nowMs ?? Date.now;
  let claimed: ClaimedRun | null = null;
  try {
    claimed = await deps.claimRun(runId);
    if (!claimed) return "skipped";

    // Step 1: what kind of event is this?
    let t0 = now();
    if (claimed.eventType !== "order.created") {
      await deps.recordStep(runId, { position: 1, name: "validate", status: "skipped", detail: { reason: "this event type has no AI step", type: claimed.eventType }, durationMs: now() - t0 });
      await deps.finishRun(runId, { status: "succeeded", error: null });
      return "succeeded";
    }
    const order = parseOrderData(claimed.payload);
    if (!order) {
      await deps.recordStep(runId, { position: 1, name: "validate", status: "error", detail: { reason: "order data is missing or malformed" }, durationMs: now() - t0 });
      await notifyStep(
        deps,
        runId,
        2,
        { runId, tenantId: claimed.tenantId, tenantName: claimed.tenantName, settings: claimed.settings, kind: "failed", runStatus: "failed", order: null, ai: null, usedFallback: false, error: "order data is missing or malformed" },
        now,
      );
      await deps.finishRun(runId, { status: "failed", error: "order data is missing or malformed" });
      return "failed";
    }
    await deps.recordStep(runId, { position: 1, name: "validate", status: "ok", detail: { code: order.code, items: order.items.length, language: order.language }, durationMs: now() - t0 });

    // Step 2: ask the free LLMs
    t0 = now();
    const outcome = await deps.generate(order);
    if (outcome.ok) {
      await deps.recordStep(runId, {
        position: 2,
        name: "llm",
        status: "ok",
        detail: {
          provider: outcome.provider,
          model: outcome.model,
          admin_summary: outcome.value.adminSummary,
          customer_message: outcome.value.customerMessage,
          attempts: outcome.attempts,
        },
        durationMs: now() - t0,
      });
      await notifyStep(
        deps,
        runId,
        3,
        { runId, tenantId: claimed.tenantId, tenantName: claimed.tenantName, settings: claimed.settings, kind: "order", runStatus: "succeeded", order, ai: outcome.value, usedFallback: false, error: null },
        now,
      );
      await deps.finishRun(runId, { status: "succeeded", error: null });
      return "succeeded";
    }

    // Step 2 failed everywhere: keep the full errors, then use the fixed texts.
    await deps.recordStep(runId, { position: 2, name: "llm", status: "error", detail: { attempts: outcome.attempts }, durationMs: now() - t0 });
    t0 = now();
    const fallback = fallbackOutput(order);
    await deps.recordStep(runId, {
      position: 3,
      name: "fallback_template",
      status: "ok",
      detail: { admin_summary: fallback.adminSummary, customer_message: fallback.customerMessage, note: "fixed text, not written by AI" },
      durationMs: now() - t0,
    });
    await notifyStep(
      deps,
      runId,
      4,
      { runId, tenantId: claimed.tenantId, tenantName: claimed.tenantName, settings: claimed.settings, kind: "order", runStatus: "degraded", order, ai: fallback, usedFallback: true, error: null },
      now,
    );
    await deps.finishRun(runId, { status: "degraded", error: `all LLM attempts failed: ${summariseAttempts(outcome.attempts)}` });
    return "degraded";
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).slice(0, 480);
    console.error("pipeline failed", message);
    if (claimed) {
      try {
        await deps.finishRun(runId, { status: "failed", error: message });
      } catch {
        // the database itself is unreachable; nothing more can be recorded
      }
    }
    return "failed";
  }
}
