import { adminFromRequest } from "@/lib/admin/session";
import { isValidSlug, setTenantSecret } from "@/lib/admin/data";
import { escapeHtml, htmlResponse } from "@/lib/admin/html";
import { generateWebhookSecret } from "@/lib/admin/test-event";
import { getTenant } from "@/lib/events/store";
import { encryptSecret } from "@/lib/tenants/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const admin = await adminFromRequest(request);
  if (!admin) return htmlResponse("دسترسی ندارید", `<p class="bad">وارد پنل شوید و دوباره تلاش کنید.</p>`, 403);

  const { slug } = await context.params;
  if (!isValidSlug(slug)) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

  try {
    const tenant = await getTenant(slug);
    if (!tenant) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

    const form = await request.formData();
    if (tenant.webhookSecretEnc && form.get("confirm") !== "yes") {
      return htmlResponse(
        "تأیید لازم است",
        `<p class="warn">این مشتری از قبل راز دارد. تعویض آن راز قبلی را باطل می‌کند. در پنل، گزینهٔ تأیید را تیک بزنید.</p>`,
        400,
      );
    }

    const secret = generateWebhookSecret();
    const encrypted = encryptSecret(secret, slug, process.env.TENANT_SECRET_KEY);
    await setTenantSecret(slug, encrypted);

    return htmlResponse(
      "راز webhook ساخته شد",
      `<div class="card"><p>مشتری: <strong>${escapeHtml(tenant.slug)}</strong></p><p>این راز را الان کپی کنید:</p><code>${escapeHtml(secret)}</code></div>
       <p class="warn">⚠️ این راز فقط همین یک بار نشان داده می‌شود و در دیتابیس فقط به‌صورت رمزگذاری‌شده می‌ماند. اگر گم شد، راز تازه بسازید. آن را در چت ننویسید و فقط در Vercel (پروژهٔ فروشگاه) بگذارید.</p>`,
    );
  } catch (error) {
    console.error("secret creation failed", error instanceof Error ? error.message : error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    return htmlResponse(
      "ساخت راز ناموفق بود",
      `<p class="bad">چیزی ذخیره نشد.</p><code>${escapeHtml(detail)}</code><p>اگر نوشته «TENANT_SECRET_KEY is not set»، کلید در Vercel نیست یا بعد از گذاشتنش deploy تازه‌ای انجام نشده.</p>`,
      500,
    );
  }
}
