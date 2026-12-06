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

/** A fake order shaped exactly like the one the shop sends (no real customer data). */
export function buildTestOrderEvent(nowMs: number = Date.now(), random: string = randomBytes(3).toString("hex")) {
  const code = `TEST-${random.toUpperCase()}`;
  return {
    event_id: `test-order-${nowMs}-${random}`,
    type: "order.created",
    data: {
      code,
      total_afn: 11000,
      city: "کابل",
      language: "fa",
      customer: { first_name: "تست", phone_masked: "0700•••000" },
      items: [
        { product: "Red Embroidered Dress", color: "Crimson", size: "S", qty: 1, unit_price_afn: 5800 },
        { product: "Green Dress with Patterned Sleeves", color: "Green", size: "M", qty: 1, unit_price_afn: 5200 },
      ],
    },
  };
}

/** Sends a signed test event to this service's own webhook URL, exactly like the shop will. */
export async function sendTestEvent(input: {
  origin: string;
  slug: string;
  secret: string;
  kind?: "ping" | "order";
  fetchImpl?: typeof fetch;
  nowMs?: number;
}): Promise<{ status: number; body: string; ms: number }> {
  const nowMs = input.nowMs ?? Date.now();
  const body = JSON.stringify(input.kind === "order" ? buildTestOrderEvent(nowMs) : buildTestEvent(nowMs));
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
