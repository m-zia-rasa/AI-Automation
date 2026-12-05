import { createHmac, timingSafeEqual } from "node:crypto";

// The shop sends two headers with every webhook:
//   x-rasa-timestamp : unix time in seconds
//   x-rasa-signature : "v1=" + hex(HMAC-SHA256(secret, `${timestamp}.${rawBody}`))
export const TIMESTAMP_HEADER = "x-rasa-timestamp";
export const SIGNATURE_HEADER = "x-rasa-signature";
export const MAX_AGE_SECONDS = 300;

export function sign(secret: string, timestamp: string, body: string): string {
  const digest = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
  return `v1=${digest}`;
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "missing" | "bad_timestamp" | "stale" | "mismatch" };

export function verifySignature(input: {
  secret: string;
  timestamp: string | null;
  signature: string | null;
  body: string;
  nowSeconds?: number;
  maxAgeSeconds?: number;
}): VerifyResult {
  const { secret, timestamp, signature, body } = input;
  if (!timestamp || !signature) return { ok: false, reason: "missing" };
  if (!/^\d{9,12}$/.test(timestamp)) return { ok: false, reason: "bad_timestamp" };

  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const maxAge = input.maxAgeSeconds ?? MAX_AGE_SECONDS;
  if (Math.abs(now - Number(timestamp)) > maxAge) return { ok: false, reason: "stale" };

  const expected = Buffer.from(sign(secret, timestamp, body));
  const received = Buffer.from(signature);
  if (expected.length !== received.length) return { ok: false, reason: "mismatch" };
  if (!timingSafeEqual(expected, received)) return { ok: false, reason: "mismatch" };
  return { ok: true };
}
