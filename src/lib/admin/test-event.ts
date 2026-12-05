import { randomBytes } from "node:crypto";
import { SIGNATURE_HEADER, sign, TIMESTAMP_HEADER } from "../events/signature.ts";

export function generateWebhookSecret(): string {
  return `whsec_${randomBytes(32).toString("base64url")}`;
}

export function buildTestEvent(nowMs: number = Date.now(), random: string = randomBytes(4).toString("hex")) {
  return {
    event_id: `test-${nowMs}-${random}`,
    type: "test.ping",
    data: { note: "admin test event" },
  };
}

/** Sends a signed test event to this service's own webhook URL, exactly like the shop will. */
export async function sendTestEvent(input: {
  origin: string;
  slug: string;
  secret: string;
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ status: number; body: string; ms: number }> {
  const nowMs = input.nowMs ?? Date.now();
  const body = JSON.stringify(buildTestEvent(nowMs));
  const timestamp = String(Math.floor(nowMs / 1000));
  const doFetch = input.fetchImpl ?? fetch;
  const started = Date.now();
  const response = await doFetch(`${input.origin}/api/webhooks/${input.slug}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      [TIMESTAMP_HEADER]: timestamp,
      [SIGNATURE_HEADER]: sign(input.secret, timestamp, body),
    },
    body,
    signal: AbortSignal.timeout(10_000),
    cache: "no-store",
  });
  const text = (await response.text()).slice(0, 500);
  return { status: response.status, body: text, ms: Date.now() - started };
}
