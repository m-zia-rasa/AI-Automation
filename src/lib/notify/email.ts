import type { SendResult } from "./telegram.ts";

function redact(text: string, secret: string): string {
  return (secret.length > 6 ? text.split(secret).join("[key]") : text).replace(/\s+/g, " ").slice(0, 300);
}

/** Resend HTTP API (free plan: 100 emails/day). Without a verified domain it only reaches the account owner's own address. */
export async function sendEmail(input: { apiKey: string; from: string; to: string; subject: string; text: string; fetchImpl?: typeof fetch }): Promise<SendResult> {
  const doFetch = input.fetchImpl ?? fetch;
  try {
    const response = await doFetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${input.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: input.from, to: [input.to], subject: input.subject.slice(0, 200), text: input.text }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (response.ok) return { ok: true };
    const body = await response.text().catch(() => "");
    return { ok: false, error: redact(`HTTP ${response.status} ${body}`, input.apiKey) };
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return { ok: false, error: redact(`${name}: ${error instanceof Error ? error.message : String(error)}`, input.apiKey) };
  }
}
