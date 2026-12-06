import { rest } from "../events/store.ts";
import { readChannels } from "../notify/channels.ts";

const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isValidSlug = (value: string): boolean => SLUG_RE.test(value);
export const isValidUuid = (value: string): boolean => UUID_RE.test(value);

export interface TenantSummary {
  slug: string;
  name: string;
  active: boolean;
  isDemo: boolean;
  hasSecret: boolean;
  telegramEnabled: boolean;
  telegramChatId: string;
  emailEnabled: boolean;
  emailTo: string;
}

export interface RunSummary {
  id: string;
  status: string;
  attempt: number;
  error: string | null;
  startedAt: string;
  finishedAt: string | null;
  tenantSlug: string;
  tenantName: string;
  eventType: string;
}

export interface RunStep {
  position: number;
  name: string;
  status: string;
  detail: unknown;
  durationMs: number | null;
}

export interface RunDetail extends RunSummary {
  externalId: string;
  receivedAt: string;
  payload: unknown;
  steps: RunStep[];
}

export async function listTenants(): Promise<TenantSummary[]> {
  const response = await rest("tenants?select=slug,name,active,is_demo,webhook_secret_enc,settings&order=created_at.asc");
  const rows = (await response.json()) as Array<{
    slug: string;
    name: string;
    active: boolean;
    is_demo: boolean;
    webhook_secret_enc: string | null;
    settings: unknown;
  }>;
  // The encrypted secret never leaves this function: pages only learn whether one exists.
  return rows.map((row) => {
    const channels = readChannels(row.settings);
    return {
      slug: row.slug,
      name: row.name,
      active: row.active,
      isDemo: row.is_demo,
      hasSecret: Boolean(row.webhook_secret_enc),
      telegramEnabled: channels.telegram.enabled,
      telegramChatId: channels.telegram.chatId ?? "",
      emailEnabled: channels.email.enabled,
      emailTo: channels.email.to ?? "",
    };
  });
}

interface RunRow {
  id: string;
  status: string;
  attempt: number;
  error: string | null;
  started_at: string;
  finished_at: string | null;
  tenant: { slug: string; name: string } | null;
  event: { type: string; external_id?: string; received_at?: string; payload?: unknown } | null;
}

function toSummary(row: RunRow): RunSummary {
  return {
    id: row.id,
    status: row.status,
    attempt: row.attempt,
    error: row.error,
    startedAt: row.started_at,
    finishedAt: row.finished_at,
    tenantSlug: row.tenant?.slug ?? "?",
    tenantName: row.tenant?.name ?? "?",
    eventType: row.event?.type ?? "?",
  };
}

export async function recentRuns(limit = 20): Promise<RunSummary[]> {
  const safeLimit = Math.min(Math.max(Math.trunc(limit), 1), 100);
  const response = await rest(
    `runs?select=id,status,attempt,error,started_at,finished_at,tenant:tenants(slug,name),event:events(type)&order=started_at.desc&limit=${safeLimit}`,
  );
  return ((await response.json()) as RunRow[]).map(toSummary);
}

export async function getRunDetail(id: string): Promise<RunDetail | null> {
  if (!isValidUuid(id)) return null;
  const runResponse = await rest(
    `runs?id=eq.${id}&select=id,status,attempt,error,started_at,finished_at,tenant:tenants(slug,name),event:events(type,external_id,received_at,payload)&limit=1`,
  );
  const rows = (await runResponse.json()) as RunRow[];
  const row = rows[0];
  if (!row) return null;
  const stepsResponse = await rest(
    `run_steps?run_id=eq.${id}&select=position,name,status,detail,duration_ms&order=position.asc`,
  );
  const steps = (await stepsResponse.json()) as Array<{
    position: number;
    name: string;
    status: string;
    detail: unknown;
    duration_ms: number | null;
  }>;
  return {
    ...toSummary(row),
    externalId: row.event?.external_id ?? "?",
    receivedAt: row.event?.received_at ?? row.started_at,
    payload: row.event?.payload ?? {},
    steps: steps.map((step) => ({
      position: step.position,
      name: step.name,
      status: step.status,
      detail: step.detail,
      durationMs: step.duration_ms,
    })),
  };
}

export async function setTenantActive(slug: string, active: boolean): Promise<void> {
  if (!isValidSlug(slug)) throw new Error("invalid slug");
  await rest(`tenants?slug=eq.${encodeURIComponent(slug)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: JSON.stringify({ active, updated_at: new Date().toISOString() }),
  });
}

export async function setTenantSecret(slug: string, encryptedSecret: string): Promise<void> {
  if (!isValidSlug(slug)) throw new Error("invalid slug");
  await rest(`tenants?slug=eq.${encodeURIComponent(slug)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: JSON.stringify({ webhook_secret_enc: encryptedSecret, updated_at: new Date().toISOString() }),
  });
}

export async function getTenantNotifyInfo(slug: string): Promise<{ name: string; settings: unknown } | null> {
  if (!isValidSlug(slug)) return null;
  const response = await rest(`tenants?slug=eq.${encodeURIComponent(slug)}&select=name,settings&limit=1`);
  const rows = (await response.json()) as Array<{ name: string; settings: unknown }>;
  return rows[0] ?? null;
}

export async function setTenantSettings(slug: string, settings: Record<string, unknown>): Promise<void> {
  if (!isValidSlug(slug)) throw new Error("invalid slug");
  await rest(`tenants?slug=eq.${encodeURIComponent(slug)}`, {
    method: "PATCH",
    prefer: "return=minimal",
    body: JSON.stringify({ settings, updated_at: new Date().toISOString() }),
  });
}
