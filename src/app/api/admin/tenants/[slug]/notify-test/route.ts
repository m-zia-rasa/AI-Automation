import { getTenantNotifyInfo, isValidSlug } from "@/lib/admin/data";
import { escapeHtml, htmlResponse } from "@/lib/admin/html";
import { adminFromRequest } from "@/lib/admin/session";
import { dispatchMessage, readNotifyEnv } from "@/lib/notify/dispatch";
import { buildTestMessage } from "@/lib/notify/message";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const NAMES: Record<string, string> = { telegram: "تلگرام", email: "ایمیل", whatsapp: "واتس‌اپ" };
const STATUS: Record<string, { text: string; cls: string }> = {
  sent: { text: "✅ ارسال شد", cls: "ok" },
  failed: { text: "❌ ناموفق", cls: "bad" },
  skipped: { text: "⏭️ رد شد", cls: "warn" },
};

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const admin = await adminFromRequest(request);
  if (!admin) return htmlResponse("دسترسی ندارید", `<p class="bad">وارد پنل شوید و دوباره تلاش کنید.</p>`, 403);

  const { slug } = await context.params;
  if (!isValidSlug(slug)) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

  try {
    const info = await getTenantNotifyInfo(slug);
    if (!info) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

    const results = await dispatchMessage(info.settings, buildTestMessage(info.name), readNotifyEnv());
    if (results.length === 0) {
      return htmlResponse("پیام آزمایشی", `<p class="warn">هیچ کانالی برای این مشتری روشن نیست. اول در بخش «تنظیم اطلاع‌رسانی» یک کانال را روشن و ذخیره کنید.</p>`, 400);
    }
    const rows = results
      .map((r) => {
        const st = STATUS[r.status] ?? { text: r.status, cls: "warn" };
        return `<div class="card"><p><strong>${escapeHtml(NAMES[r.channel] ?? r.channel)}</strong>: <span class="${st.cls}">${st.text}</span></p>${r.error ? `<code>${escapeHtml(r.error)}</code>` : ""}</div>`;
      })
      .join("");
    return htmlResponse("نتیجهٔ پیام آزمایشی", rows + `<p>اگر «ارسال شد» دیدید، پیام باید همین حالا در همان کانال برسد.</p>`);
  } catch (error) {
    console.error("notify test failed", error instanceof Error ? error.message : error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    return htmlResponse("آزمایش ناموفق بود", `<p class="bad">انجام نشد.</p><code>${escapeHtml(detail)}</code>`, 500);
  }
}
