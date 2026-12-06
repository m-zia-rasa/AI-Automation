export type SendResult = { ok: true } | { ok: false; error: string };

function redact(text: string, secret: string): string {
  return (secret.length > 6 ? text.split(secret).join("[token]") : text).replace(/\s+/g, " ").slice(0, 300);
}

/** Telegram Bot API, plain text (no markup, so nothing in the text can break the message). */
export async function sendTelegram(input: { token: string; chatId: string; text: string; fetchImpl?: typeof fetch }): Promise<SendResult> {
  const doFetch = input.fetchImpl ?? fetch;
  try {
    const response = await doFetch(`https://api.telegram.org/bot${input.token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: input.chatId, text: input.text.slice(0, 4000), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    const data = (await response.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (response.ok && data.ok === true) return { ok: true };
    return { ok: false, error: redact(`HTTP ${response.status} ${data.description ?? ""}`, input.token) };
  } catch (error) {
    const name = error instanceof Error ? error.name : "Error";
    return { ok: false, error: redact(`${name}: ${error instanceof Error ? error.message : String(error)}`, input.token) };
  }
}
