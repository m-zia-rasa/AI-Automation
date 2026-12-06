import { readChannels } from "./channels.ts";
import { sendEmail } from "./email.ts";
import { buildAdminMessage } from "./message.ts";
import { sendTelegram } from "./telegram.ts";
import type { ChannelResult, NotifyInput } from "./types.ts";

export interface NotifyEnv {
  TELEGRAM_BOT_TOKEN?: string;
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  APP_BASE_URL?: string;
}

export function readNotifyEnv(): NotifyEnv {
  return {
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    RESEND_API_KEY: process.env.RESEND_API_KEY,
    EMAIL_FROM: process.env.EMAIL_FROM,
    APP_BASE_URL: process.env.APP_BASE_URL,
  };
}

export const DEFAULT_EMAIL_FROM = "RASA Automation <onboarding@resend.dev>";

/**
 * Sends one message through every ENABLED channel of the tenant, in parallel. Channels that are
 * switched off are left out completely. A channel that is on but cannot work is reported as "skipped"
 * with the reason. Never throws.
 */
export async function dispatchMessage(
  settings: unknown,
  message: { subject: string; text: string },
  env: NotifyEnv,
  fetchImpl?: typeof fetch,
): Promise<ChannelResult[]> {
  const channels = readChannels(settings);
  const jobs: Array<Promise<ChannelResult>> = [];

  if (channels.telegram.enabled) {
    jobs.push(
      (async (): Promise<ChannelResult> => {
        if (!env.TELEGRAM_BOT_TOKEN) return { channel: "telegram", status: "skipped", error: "TELEGRAM_BOT_TOKEN is not set" };
        if (!channels.telegram.chatId) return { channel: "telegram", status: "skipped", error: "no valid Telegram chat id saved for this tenant" };
        const result = await sendTelegram({ token: env.TELEGRAM_BOT_TOKEN, chatId: channels.telegram.chatId, text: message.text, fetchImpl });
        return result.ok ? { channel: "telegram", status: "sent", error: null } : { channel: "telegram", status: "failed", error: result.error };
      })(),
    );
  }
  if (channels.email.enabled) {
    jobs.push(
      (async (): Promise<ChannelResult> => {
        if (!env.RESEND_API_KEY) return { channel: "email", status: "skipped", error: "RESEND_API_KEY is not set" };
        if (!channels.email.to) return { channel: "email", status: "skipped", error: "no valid e-mail address saved for this tenant" };
        const result = await sendEmail({
          apiKey: env.RESEND_API_KEY,
          from: env.EMAIL_FROM || DEFAULT_EMAIL_FROM,
          to: channels.email.to,
          subject: message.subject,
          text: message.text,
          fetchImpl,
        });
        return result.ok ? { channel: "email", status: "sent", error: null } : { channel: "email", status: "failed", error: result.error };
      })(),
    );
  }
  if (channels.whatsapp.enabled) {
    jobs.push(Promise.resolve<ChannelResult>({ channel: "whatsapp", status: "skipped", error: "WhatsApp is not built yet" }));
  }

  const settled = await Promise.allSettled(jobs);
  return settled.map((item, index): ChannelResult => {
    if (item.status === "fulfilled") return item.value;
    return { channel: "telegram", status: "failed", error: `unexpected: ${String(item.reason).slice(0, 200)} (job ${index})` };
  });
}

/** What the pipeline calls after a run: build the admin message, send it, return per-channel results. */
export async function notifyRun(input: NotifyInput, env: NotifyEnv, fetchImpl?: typeof fetch): Promise<ChannelResult[]> {
  return dispatchMessage(input.settings, buildAdminMessage(input, env.APP_BASE_URL), env, fetchImpl);
}
