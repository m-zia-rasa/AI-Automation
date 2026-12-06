import type { NotifyInput } from "./types.ts";

const afn = (n: number) => n.toLocaleString("en-US");

/** The text the shop admin receives (Dari). Customer data stays limited to what the pipeline already holds. */
export function buildAdminMessage(input: NotifyInput, baseUrl: string | undefined): { subject: string; text: string } {
  const link = baseUrl ? `\n🔗 ${baseUrl.replace(/\/+$/, "")}/admin/runs/${input.runId}` : "";

  if (input.kind === "failed" || !input.order || !input.ai) {
    const text = `⚠️ یک رویداد پردازش نشد\nمشتری: ${input.tenantName}\nعلت: ${input.error ?? "نامشخص"}${link}`;
    return { subject: `⚠️ اجرای ناموفق — ${input.tenantName}`, text: text.slice(0, 3500) };
  }

  const lines = [
    `🛒 سفارش تازه — ${input.tenantName}`,
    `کد: ${input.order.code}`,
    `مجموع: ${afn(input.order.totalAfn)} افغانی`,
    `شهر: ${input.order.city}`,
    "",
    "📝 خلاصه:",
    input.ai.adminSummary,
    "",
    "💬 پیام پیشنهادی برای مشتری:",
    input.ai.customerMessage,
  ];
  if (input.usedFallback) lines.push("", "⚠️ این متن‌ها ثابت‌اند؛ هوش مصنوعی در دسترس نبود.");
  return { subject: `🛒 سفارش تازه ${input.order.code} — ${input.tenantName}`, text: (lines.join("\n") + link).slice(0, 3500) };
}

export function buildTestMessage(tenantName: string): { subject: string; text: string } {
  return {
    subject: `✅ پیام آزمایشی — ${tenantName}`,
    text: `✅ پیام آزمایشی اطلاع‌رسانی\nمشتری: ${tenantName}\nاگر این پیام را می‌بینید، این کانال درست کار می‌کند.`,
  };
}
