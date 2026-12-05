import { RateLimiter } from "./rate-limit.ts";
import { verifySignature } from "./signature.ts";

export const MAX_BODY_BYTES = 64 * 1024;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
const TYPE_RE = /^[a-z0-9_.:-]{1,60}$/i;

export interface TenantRecord {
  id: string;
  slug: string;
  active: boolean;
  webhookSecretEnc: string | null;
}

export interface WebhookDeps {
  getTenant(slug: string): Promise<TenantRecord | null>;
  /** Returns null when the event (tenant + external id) was already stored. */
  insertEvent(input: {
    tenantId: string;
    externalId: string;
    type: string;
    payload: Record<string, unknown>;
  }): Promise<{ id: string } | null>;
  createRun(input: { tenantId: string; eventId: string }): Promise<{ id: string }>;
  deleteEvent(eventId: string): Promise<void>;
  decryptSecret(encrypted: string, tenantSlug: string): string;
  limiter: RateLimiter;
  nowSeconds?: () => number;
}

export interface WebhookRequest {
  slug: string;
  ip: string;
  timestamp: string | null;
  signature: string | null;
  contentLength: number | null;
  body: string;
}

export interface WebhookResult {
  status: number;
  body: Record<string, unknown>;
  headers?: Record<string, string>;
}

const UNAUTHORIZED: WebhookResult = { status: 401, body: { ok: false, error: "unauthorized" } };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function handleWebhook(deps: WebhookDeps, req: WebhookRequest): Promise<WebhookResult> {
  // 1. Flood brake (cheap, before any database work)
  const limited = deps.limiter.check(`${req.slug}|${req.ip}`);
  if (!limited.allowed) {
    return {
      status: 429,
      body: { ok: false, error: "rate_limited" },
      headers: { "retry-after": String(limited.retryAfterSeconds) },
    };
  }

  // 2. Size limit
  if ((req.contentLength !== null && req.contentLength > MAX_BODY_BYTES) || Buffer.byteLength(req.body) > MAX_BODY_BYTES) {
    return { status: 413, body: { ok: false, error: "payload_too_large" } };
  }

  // 3. Tenant. Unknown, inactive and secret-less tenants all look the same from outside.
  if (!SLUG_RE.test(req.slug)) return UNAUTHORIZED;
  const tenant = await deps.getTenant(req.slug);
  if (!tenant || !tenant.active || !tenant.webhookSecretEnc) return UNAUTHORIZED;

  // 4. Signature + time window
  const secret = deps.decryptSecret(tenant.webhookSecretEnc, tenant.slug);
  const verified = verifySignature({
    secret,
    timestamp: req.timestamp,
    signature: req.signature,
    body: req.body,
    nowSeconds: deps.nowSeconds?.(),
  });
  if (!verified.ok) return UNAUTHORIZED;

  // 5. Shape of the event
  let parsed: unknown;
  try {
    parsed = JSON.parse(req.body);
  } catch {
    return { status: 400, body: { ok: false, error: "invalid_json" } };
  }
  if (!isPlainObject(parsed)) return { status: 400, body: { ok: false, error: "invalid_event" } };
  const { event_id: eventId, type, data } = parsed;
  if (typeof eventId !== "string" || eventId.length < 1 || eventId.length > 120) {
    return { status: 400, body: { ok: false, error: "invalid_event_id" } };
  }
  if (typeof type !== "string" || !TYPE_RE.test(type)) {
    return { status: 400, body: { ok: false, error: "invalid_type" } };
  }
  if (!isPlainObject(data)) return { status: 400, body: { ok: false, error: "invalid_data" } };

  // 6. Store once (duplicate events are acknowledged but not processed again)
  const event = await deps.insertEvent({ tenantId: tenant.id, externalId: eventId, type, payload: data });
  if (!event) return { status: 200, body: { ok: true, status: "duplicate" } };

  try {
    const run = await deps.createRun({ tenantId: tenant.id, eventId: event.id });
    return { status: 202, body: { ok: true, status: "accepted", run_id: run.id } };
  } catch (error) {
    // No run was created: remove the event so a retry from the sender is not seen as a duplicate.
    await deps.deleteEvent(event.id).catch(() => undefined);
    throw error;
  }
}
