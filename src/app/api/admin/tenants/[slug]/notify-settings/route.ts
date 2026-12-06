import { NextResponse } from "next/server";
import { originOf } from "@/lib/admin/auth";
import { getTenantNotifyInfo, isValidSlug, setTenantSettings } from "@/lib/admin/data";
import { escapeHtml, htmlResponse } from "@/lib/admin/html";
import { adminFromRequest } from "@/lib/admin/session";
import { isValidChatId, isValidEmail, mergeChannelSettings } from "@/lib/notify/channels";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const admin = await adminFromRequest(request);
  if (!admin) return htmlResponse("دسترسی ندارید", `<p class="bad">وارد پنل شوید و دوباره تلاش کنید.</p>`, 403);

  const { slug } = await context.params;
  if (!isValidSlug(slug)) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

  const form = await request.formData();
  const telegramEnabled = form.get("telegram_enabled") === "on";
  const chatId = String(form.get("telegram_chat_id") ?? "").trim();
  const emailEnabled = form.get("email_enabled") === "on";
  const emailTo = String(form.get("email_to") ?? "").trim();

  const problems: string[] = [];
  if (chatId && !isValidChatId(chatId)) problems.push("شناسهٔ چت تلگرام باید فقط عدد باشد (مثلاً 123456789).");
  if (emailTo && !isValidEmail(emailTo)) problems.push("آدرس ایمیل درست نیست.");
  if (telegramEnabled && !chatId) problems.push("برای روشن کردن تلگرام، شناسهٔ چت را وارد کنید.");
  if (emailEnabled && !emailTo) problems.push("برای روشن کردن ایمیل، آدرس ایمیل را وارد کنید.");
  if (problems.length > 0) {
    return htmlResponse("تنظیمات ذخیره نشد", problems.map((p) => `<p class="warn">${escapeHtml(p)}</p>`).join(""), 400);
  }

  try {
    const info = await getTenantNotifyInfo(slug);
    if (!info) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);
    const merged = mergeChannelSettings(info.settings, {
      telegram: { enabled: telegramEnabled, chatId: chatId || null },
      email: { enabled: emailEnabled, to: emailTo || null },
    });
    await setTenantSettings(slug, merged);
    return NextResponse.redirect(new URL("/admin", originOf(request)), 303);
  } catch (error) {
    console.error("save notify settings failed", error instanceof Error ? error.message : error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    return htmlResponse("ذخیره ناموفق بود", `<p class="bad">ذخیره نشد.</p><code>${escapeHtml(detail)}</code>`, 500);
  }
}
