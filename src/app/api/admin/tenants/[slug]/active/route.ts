import { NextResponse } from "next/server";
import { adminFromRequest } from "@/lib/admin/session";
import { originOf } from "@/lib/admin/auth";
import { isValidSlug, setTenantActive } from "@/lib/admin/data";
import { escapeHtml, htmlResponse } from "@/lib/admin/html";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ slug: string }> }) {
  const admin = await adminFromRequest(request);
  if (!admin) return htmlResponse("دسترسی ندارید", `<p class="bad">وارد پنل شوید و دوباره تلاش کنید.</p>`, 403);

  const { slug } = await context.params;
  if (!isValidSlug(slug)) return htmlResponse("پیدا نشد", `<p class="bad">این مشتری وجود ندارد.</p>`, 404);

  try {
    const form = await request.formData();
    const value = form.get("active");
    if (value !== "true" && value !== "false") {
      return htmlResponse("درخواست نادرست", `<p class="bad">مقدار نامعتبر.</p>`, 400);
    }
    await setTenantActive(slug, value === "true");
    return NextResponse.redirect(new URL("/admin", originOf(request)), 303);
  } catch (error) {
    console.error("toggle active failed", error instanceof Error ? error.message : error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    return htmlResponse("تغییر ناموفق بود", `<p class="bad">ذخیره نشد.</p><code>${escapeHtml(detail)}</code>`, 500);
  }
}
