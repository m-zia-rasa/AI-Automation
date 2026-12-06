import assert from "node:assert/strict";
import { test } from "node:test";
import { isValidChatId, isValidEmail, mergeChannelSettings, readChannels } from "./channels.ts";
import { dispatchMessage } from "./dispatch.ts";
import { sendEmail } from "./email.ts";
import { buildAdminMessage, buildTestMessage } from "./message.ts";
import { sendTelegram } from "./telegram.ts";
import type { NotifyInput } from "./types.ts";

type Call = { url: string; init: RequestInit };
function fakeFetch(handler: (url: string, init: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const impl = (async (input: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(input), init: init ?? {} });
    return handler(String(input), init ?? {});
  }) as typeof fetch;
  return { impl, calls };
}

const order = { code: "ZH-1", totalAfn: 16600, city: "Kabul", language: "fa" as const, firstName: "Ali", phoneMasked: "0799•••456", items: [] };
const input: NotifyInput = {
  runId: "11111111-1111-1111-1111-111111111111",
  tenantId: "t1",
  tenantName: "Zeb Hazaragi",
  settings: {},
  kind: "order",
  runStatus: "succeeded",
  order,
  ai: { adminSummary: "سفارش تازه از کابل", customerMessage: "سفارش شما ZH-1 ثبت شد" },
  usedFallback: false,
  error: null,
};

test("channel settings: reading is safe and invalid values are ignored", () => {
  assert.deepEqual(readChannels(undefined), { telegram: { enabled: false, chatId: null }, email: { enabled: false, to: null }, whatsapp: { enabled: false } });
  const c = readChannels({ channels: { telegram: { enabled: true, chat_id: "12345678" }, email: { enabled: true, to: "bad address" } } });
  assert.equal(c.telegram.chatId, "12345678");
  assert.equal(c.email.to, null);
});

test("channel settings: saving keeps every other setting", () => {
  const merged = mergeChannelSettings(
    { language: "fa", channels: { whatsapp: { enabled: false }, telegram: { enabled: false } } },
    { telegram: { enabled: true, chatId: "-1001234567890" }, email: { enabled: true, to: "a@b.co" } },
  ) as { language: string; channels: Record<string, Record<string, unknown>> };
  assert.equal(merged.language, "fa");
  assert.deepEqual(merged.channels.whatsapp, { enabled: false });
  assert.deepEqual(merged.channels.telegram, { enabled: true, chat_id: "-1001234567890" });
  assert.deepEqual(merged.channels.email, { enabled: true, to: "a@b.co" });
});

test("validators", () => {
  assert.equal(isValidChatId("123456789"), true);
  assert.equal(isValidChatId("-1001234567890"), true);
  assert.equal(isValidChatId("abc"), false);
  assert.equal(isValidChatId("12"), false);
  assert.equal(isValidEmail("owner@example.com"), true);
  assert.equal(isValidEmail("owner@"), false);
  assert.equal(isValidEmail("a b@c.com"), false);
});

test("admin message: order, fallback warning, link, failure", () => {
  const ok = buildAdminMessage(input, "https://app.example/");
  assert.match(ok.subject, /ZH-1/);
  assert.match(ok.text, /16,600/);
  assert.match(ok.text, /سفارش تازه از کابل/);
  assert.match(ok.text, /https:\/\/app\.example\/admin\/runs\/11111111/);
  assert.ok(!ok.text.includes("0799•••456"), "phone is not repeated in notifications");
  assert.match(buildAdminMessage({ ...input, usedFallback: true }, undefined).text, /ثابت/);
  assert.ok(!buildAdminMessage(input, undefined).text.includes("http"));
  const failed = buildAdminMessage({ ...input, kind: "failed", order: null, ai: null, error: "boom" }, undefined);
  assert.match(failed.text, /boom/);
  assert.match(buildTestMessage("Shop").text, /آزمایشی/);
});

test("telegram: success, error text kept, token hidden, network error swallowed", async () => {
  const ok = fakeFetch(() => Response.json({ ok: true }));
  assert.deepEqual(await sendTelegram({ token: "123456:SECRET-TOKEN", chatId: "99999", text: "hi", fetchImpl: ok.impl }), { ok: true });
  assert.equal(ok.calls[0].url, "https://api.telegram.org/bot123456:SECRET-TOKEN/sendMessage");
  assert.equal(JSON.parse(String(ok.calls[0].init.body)).chat_id, "99999");

  const bad = fakeFetch(() => Response.json({ ok: false, description: "Bad Request: chat not found 123456:SECRET-TOKEN" }, { status: 400 }));
  const failed = await sendTelegram({ token: "123456:SECRET-TOKEN", chatId: "1", text: "hi", fetchImpl: bad.impl });
  assert.equal(failed.ok, false);
  if (!failed.ok) {
    assert.match(failed.error, /chat not found/);
    assert.ok(!failed.error.includes("SECRET-TOKEN"));
  }
  const down = fakeFetch(() => {
    throw new TypeError("fetch failed https://api.telegram.org/bot123456:SECRET-TOKEN/sendMessage");
  });
  const r = await sendTelegram({ token: "123456:SECRET-TOKEN", chatId: "1", text: "hi", fetchImpl: down.impl });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(!r.error.includes("SECRET-TOKEN"));
});

test("email: success and API error", async () => {
  const ok = fakeFetch(() => Response.json({ id: "abc" }));
  assert.deepEqual(await sendEmail({ apiKey: "re_secretkey123", from: "A <a@b.co>", to: "owner@example.com", subject: "s", text: "t", fetchImpl: ok.impl }), { ok: true });
  const body = JSON.parse(String(ok.calls[0].init.body));
  assert.deepEqual(body.to, ["owner@example.com"]);
  assert.equal((ok.calls[0].init.headers as Record<string, string>).authorization, "Bearer re_secretkey123");
  const bad = fakeFetch(() => new Response('{"message":"You can only send testing emails to your own email address re_secretkey123"}', { status: 403 }));
  const r = await sendEmail({ apiKey: "re_secretkey123", from: "A <a@b.co>", to: "x@y.co", subject: "s", text: "t", fetchImpl: bad.impl });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, /own email address/);
    assert.ok(!r.error.includes("re_secretkey123"));
  }
});

const env = { TELEGRAM_BOT_TOKEN: "123456:TOKEN", RESEND_API_KEY: "re_key123456" };
const both = { channels: { telegram: { enabled: true, chat_id: "555555" }, email: { enabled: true, to: "owner@example.com" } } };
const msg = { subject: "s", text: "t" };

test("dispatch: both channels on and configured -> two messages sent", async () => {
  const { impl, calls } = fakeFetch((url) => (url.includes("telegram") ? Response.json({ ok: true }) : Response.json({ id: "1" })));
  const results = await dispatchMessage(both, msg, env, impl);
  assert.deepEqual(results.map((r) => `${r.channel}:${r.status}`).sort(), ["email:sent", "telegram:sent"]);
  assert.equal(calls.length, 2);
});

test("dispatch: switched-off channels are not touched; nothing on -> empty result", async () => {
  const { impl, calls } = fakeFetch(() => Response.json({ ok: true }));
  assert.deepEqual(await dispatchMessage({}, msg, env, impl), []);
  assert.deepEqual(await dispatchMessage({ channels: { telegram: { enabled: false, chat_id: "555555" } } }, msg, env, impl), []);
  assert.equal(calls.length, 0);
});

test("dispatch: a channel that is on but missing key / recipient is 'skipped' with the reason", async () => {
  const { impl, calls } = fakeFetch(() => Response.json({ ok: true }));
  const noKeys = await dispatchMessage(both, msg, {}, impl);
  assert.ok(noKeys.every((r) => r.status === "skipped"));
  assert.match(noKeys.find((r) => r.channel === "telegram")?.error ?? "", /TELEGRAM_BOT_TOKEN/);
  assert.match(noKeys.find((r) => r.channel === "email")?.error ?? "", /RESEND_API_KEY/);
  const noRecipient = await dispatchMessage({ channels: { telegram: { enabled: true } } }, msg, env, impl);
  assert.match(noRecipient[0].error ?? "", /chat id/);
  assert.equal(calls.length, 0);
});

test("dispatch: one failing channel does not stop the other; WhatsApp reports 'not built yet'", async () => {
  const { impl } = fakeFetch((url) => (url.includes("telegram") ? new Response("{}", { status: 500 }) : Response.json({ id: "1" })));
  const results = await dispatchMessage({ channels: { ...both.channels, whatsapp: { enabled: true } } }, msg, env, impl);
  assert.equal(results.find((r) => r.channel === "telegram")?.status, "failed");
  assert.equal(results.find((r) => r.channel === "email")?.status, "sent");
  assert.match(results.find((r) => r.channel === "whatsapp")?.error ?? "", /not built/);
});
