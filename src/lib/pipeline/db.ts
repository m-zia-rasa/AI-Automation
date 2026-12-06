import { rest } from "../events/store.ts";
import type { ClaimedRun, StepRecord } from "./runner.ts";

const STALE_RUNNING_MS = 5 * 60 * 1000;

interface ClaimRow {
  id: string;
}

async function patchRun(filter: string, body: Record<string, unknown>): Promise<ClaimRow[]> {
  const response = await rest(`runs?${filter}&select=id`, {
    method: "PATCH",
    prefer: "return=representation",
    body: JSON.stringify(body),
  });
  return (await response.json()) as ClaimRow[];
}

/** Atomically moves a queued run (or a run stuck in "running" for 5+ minutes) to "running". */
export async function claimRun(runId: string): Promise<ClaimedRun | null> {
  const now = new Date();
  const start = { status: "running", started_at: now.toISOString(), finished_at: null, error: null };
  let claimed = await patchRun(`id=eq.${runId}&status=eq.queued`, start);
  if (claimed.length === 0) {
    const staleBefore = new Date(now.getTime() - STALE_RUNNING_MS).toISOString();
    claimed = await patchRun(`id=eq.${runId}&status=eq.running&started_at=lt.${encodeURIComponent(staleBefore)}`, start);
    if (claimed.length > 0) await rest(`run_steps?run_id=eq.${runId}`, { method: "DELETE" });
  }
  if (claimed.length === 0) return null;

  const response = await rest(`runs?id=eq.${runId}&select=id,tenant_id,event:events(type,payload),tenant:tenants(name,settings)&limit=1`);
  const rows = (await response.json()) as Array<{
    id: string;
    tenant_id: string;
    event: { type: string; payload: unknown } | null;
    tenant: { name: string; settings: unknown } | null;
  }>;
  const row = rows[0];
  if (!row || !row.event) throw new Error("run has no event");
  return {
    id: row.id,
    eventType: row.event.type,
    payload: row.event.payload,
    tenantId: row.tenant_id,
    tenantName: row.tenant?.name ?? "?",
    settings: row.tenant?.settings ?? {},
  };
}

export async function recordStep(runId: string, step: StepRecord): Promise<void> {
  await rest("run_steps", {
    method: "POST",
    prefer: "return=minimal",
    body: JSON.stringify({
      run_id: runId,
      position: step.position,
      name: step.name,
      status: step.status,
      detail: step.detail,
      duration_ms: Math.max(0, Math.round(step.durationMs)),
    }),
  });
}

export async function finishRun(runId: string, result: { status: "succeeded" | "degraded" | "failed"; error: string | null }): Promise<void> {
  await rest(`runs?id=eq.${runId}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: JSON.stringify({ status: result.status, error: result.error ? result.error.slice(0, 500) : null, finished_at: new Date().toISOString() }),
  });
}

/** Re-run: a waiting run is processed as it is; a finished run gets a new run (attempt + 1) so history stays. */
export async function createRerun(runId: string): Promise<{ ok: true; runId: string } | { ok: false; reason: "not_found" | "busy" | "conflict" }> {
  const response = await rest(`runs?id=eq.${runId}&select=id,status,tenant_id,event_id&limit=1`);
  const rows = (await response.json()) as Array<{ id: string; status: string; tenant_id: string; event_id: string }>;
  const source = rows[0];
  if (!source) return { ok: false, reason: "not_found" };
  // A run that is still waiting (for example one created before the AI step existed) is simply processed.
  if (source.status === "queued") return { ok: true, runId: source.id };

  const latestResponse = await rest(`runs?event_id=eq.${source.event_id}&select=id,status,attempt&order=attempt.desc&limit=1`);
  const latest = ((await latestResponse.json()) as Array<{ id: string; status: string; attempt: number }>)[0];
  if (!latest) return { ok: false, reason: "not_found" };
  if (latest.status === "queued" || latest.status === "running") return { ok: false, reason: "busy" };

  try {
    const created = await rest("runs", {
      method: "POST",
      prefer: "return=representation",
      body: JSON.stringify({ tenant_id: source.tenant_id, event_id: source.event_id, attempt: latest.attempt + 1 }),
    });
    const createdRows = (await created.json()) as Array<{ id: string }>;
    if (!createdRows[0]) return { ok: false, reason: "conflict" };
    return { ok: true, runId: createdRows[0].id };
  } catch (error) {
    // UNIQUE (event_id, attempt): somebody else created the same attempt at the same time
    if (error instanceof Error && error.message.includes("409")) return { ok: false, reason: "conflict" };
    throw error;
  }
}

export interface RetryRow {
  id: string;
  status: string;
  attempt: number;
  event_id: string;
  started_at: string;
}

export interface RetryCandidate {
  id: string;
  /** "process": work on this very run. "rerun": create a new attempt first. */
  mode: "process" | "rerun";
}

const STUCK_AFTER_MS = 10 * 60 * 1000;
export const MAX_ATTEMPTS = 3;

/** Picks what the daily job should work on: stuck runs, and failed / degraded runs with attempts left. */
export function pickRetryCandidates(rows: RetryRow[], nowMs: number): RetryCandidate[] {
  const latest = new Map<string, RetryRow>();
  for (const row of rows) {
    const current = latest.get(row.event_id);
    if (!current || row.attempt > current.attempt) latest.set(row.event_id, row);
  }
  const picked: Array<RetryCandidate & { startedAt: number }> = [];
  for (const row of latest.values()) {
    const startedAt = new Date(row.started_at).getTime();
    const stuck = nowMs - startedAt > STUCK_AFTER_MS;
    if ((row.status === "queued" || row.status === "running") && stuck) {
      picked.push({ id: row.id, mode: "process", startedAt });
    } else if ((row.status === "failed" || row.status === "degraded") && row.attempt < MAX_ATTEMPTS) {
      picked.push({ id: row.id, mode: "rerun", startedAt });
    }
  }
  return picked.sort((a, b) => a.startedAt - b.startedAt).map(({ id, mode }) => ({ id, mode }));
}

export async function findRetryCandidates(nowMs: number = Date.now()): Promise<RetryCandidate[]> {
  const since = new Date(nowMs - 3 * 24 * 60 * 60 * 1000).toISOString();
  const response = await rest(`runs?select=id,status,attempt,event_id,started_at&started_at=gt.${encodeURIComponent(since)}&order=started_at.desc&limit=300`);
  return pickRetryCandidates((await response.json()) as RetryRow[], nowMs);
}
