import { adminFromRequest } from "@/lib/admin/session";
import { originOf } from "@/lib/admin/auth";
import { isValidSlug, isValidUuid } from "@/lib/admin/data";
import { escapeHtml, htmlResponse } from "@/lib/admin/html";
import { sendTestEvent } from "@/lib/admin/test-event";
import { getTenant } from "@/lib/events/store";
import { decryptSecret } from "@/lib/tenants/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MEANING: Record<number, string> = {
  202: "✅ موفق: webhook امضا را پذیرفت و یک اجرای تازه (در صف) ثبت کرد.",
  200: "ℹ️ این رویداد قبلاً ثبت شده بود (تکراری) و دوباره پردازش نشد.",
  400: "رویداد ساختار نادرست داشت.",
  401: "❌ رد شد: امضا درست نیست، مشتری غیرفعال است، یا راز ندارد.",
  413: "حجم رویداد بیشتر از حد مجاز بود.",
  429: "تعداد درخواست‌ها زیاد بود. کمی صبر کنید.",
  500: "❌ خطای داخلی سرور. لاگ Vercel را ببینید (معمولاً دیتابیس یا کلیدها).",
};

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const admin = await adminFromRequest(request);
  if (!admin) return htmlResponse("دسترسی ندارید", `<p class="bad">وارد پنل شوید و دوباره تلاش کنید.</p>`, 403);

  const { slug } = await context.params;
  if (!isValidSlug(slug)) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

  try {
    const tenant = await getTenant(slug);
    if (!tenant) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);
    if (!tenant.webhookSecretEnc) {
      return htmlResponse("راز ندارد", `<p class="warn">اول برای این مشتری «ساخت راز webhook» را بزنید.</p>`, 400);
    }

    const form = await request.formData();
    const kind = form.get("kind") === "order" ? "order" : "ping";
    const secret = decryptSecret(tenant.webhookSecretEnc, slug, process.env.TENANT_SECRET_KEY);
    const result = await sendTestEvent({ origin: originOf(request), slug, secret, kind });
    let runLink = "";
    try {
      const runId = (JSON.parse(result.body) as { run_id?: unknown }).run_id;
      if (typeof runId === "string" && isValidUuid(runId)) {
        runLink = `<p><a href="/admin/runs/${runId}">دیدن این اجرا ←</a></p>`;
      }
    } catch {
      // the body was not JSON; no link
    }
    const meaning = MEANING[result.status] ?? "پاسخ غیرمنتظره.";
    const cls = result.status === 202 ? "ok" : result.status === 200 ? "warn" : "bad";

    return htmlResponse(
      "نتیجهٔ رویداد آزمایشی",
      `<div class="card"><p>مشتری: <strong>${escapeHtml(slug)}</strong></p><p class="${cls}">${escapeHtml(meaning)}</p><p>کد پاسخ: <strong>${result.status}</strong> (${result.ms} میلی‌ثانیه)</p><code>${escapeHtml(result.body || "(بدنهٔ خالی)")}</code></div>
       ${runLink}
       <p>${kind === "order" ? "پردازش با هوش مصنوعی بعد از پاسخ شروع می‌شود و چند ثانیه طول می‌کشد. صفحهٔ اجرا را تازه کنید." : "این رویداد ساده است و مرحلهٔ هوش مصنوعی ندارد."}</p>`,
      result.status === 202 || result.status === 200 ? 200 : 502,
    );
  } catch (error) {
    console.error("test event failed", error instanceof Error ? error.message : error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    return htmlResponse(
      "ارسال آزمایشی ناموفق بود",
      `<p class="bad">رویداد فرستاده نشد.</p><code>${escapeHtml(detail)}</code>`,
      500,
    );
  }
}
