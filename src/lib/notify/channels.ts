// Reads and updates the per-tenant notification settings stored in tenants.settings.channels.
// Shape: { channels: { telegram: { enabled, chat_id }, email: { enabled, to }, whatsapp: { enabled } } }

export interface ChannelSettings {
  telegram: { enabled: boolean; chatId: string | null };
  email: { enabled: boolean; to: string | null };
  whatsapp: { enabled: boolean };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const isValidChatId = (value: string): boolean => /^-?\d{3,20}$/.test(value);
export const isValidEmail = (value: string): boolean => value.length <= 254 && /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']{2,}$/.test(value);

export function readChannels(settings: unknown): ChannelSettings {
  const channels = isObject(settings) && isObject(settings.channels) ? settings.channels : {};
  const telegram = isObject(channels.telegram) ? channels.telegram : {};
  const email = isObject(channels.email) ? channels.email : {};
  const whatsapp = isObject(channels.whatsapp) ? channels.whatsapp : {};
  return {
    telegram: {
      enabled: telegram.enabled === true,
      chatId: typeof telegram.chat_id === "string" && isValidChatId(telegram.chat_id) ? telegram.chat_id : null,
    },
    email: {
      enabled: email.enabled === true,
      to: typeof email.to === "string" && isValidEmail(email.to) ? email.to : null,
    },
    whatsapp: { enabled: whatsapp.enabled === true },
  };
}

/** Returns new settings with the telegram / email part replaced; every other setting is kept. */
export function mergeChannelSettings(
  settings: unknown,
  patch: { telegram: { enabled: boolean; chatId: string | null }; email: { enabled: boolean; to: string | null } },
): Record<string, unknown> {
  const base = isObject(settings) ? settings : {};
  const channels = isObject(base.channels) ? base.channels : {};
  return {
    ...base,
    channels: {
      ...channels,
      telegram: { enabled: patch.telegram.enabled, ...(patch.telegram.chatId ? { chat_id: patch.telegram.chatId } : {}) },
      email: { enabled: patch.email.enabled, ...(patch.email.to ? { to: patch.email.to } : {}) },
    },
  };
}
