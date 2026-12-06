import { NextResponse } from "next/server";
import { originOf } from "@/lib/admin/auth";
import { isValidUuid } from "@/lib/admin/data";
import { escapeHtml, htmlResponse } from "@/lib/admin/html";
import { adminFromRequest } from "@/lib/admin/session";
import { createRerun } from "@/lib/pipeline/db";
import { runPipeline } from "@/lib/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const admin = await adminFromRequest(request);
  if (!admin) return htmlResponse("دسترسی ندارید", `<p class="bad">وارد پنل شوید و دوباره تلاش کنید.</p>`, 403);

  const { id } = await context.params;
  if (!isValidUuid(id)) return htmlResponse("پیدا نشد", `<p class="bad">این اجرا وجود ندارد.</p>`, 404);

  try {
    const created = await createRerun(id);
    if (!created.ok) {
      const text =
        created.reason === "busy"
          ? "این رویداد همین حالا در صف یا در حال اجراست. چند لحظه صبر کنید."
          : created.reason === "conflict"
            ? "همزمان اجرای دیگری ساخته شد. صفحه را تازه کنید."
            : "این اجرا پیدا نشد.";
      return htmlResponse("اجرای دوباره ممکن نشد", `<p class="warn">${escapeHtml(text)}</p>`, created.reason === "not_found" ? 404 : 409);
    }
    await runPipeline(created.runId);
    return NextResponse.redirect(new URL(`/admin/runs/${created.runId}`, originOf(request)), 303);
  } catch (error) {
    console.error("rerun failed", error instanceof Error ? error.message : error);
    const detail = error instanceof Error ? error.message.slice(0, 200) : "unknown";
    return htmlResponse("اجرای دوباره ناموفق بود", `<p class="bad">انجام نشد.</p><code>${escapeHtml(detail)}</code>`, 500);
  }
}
