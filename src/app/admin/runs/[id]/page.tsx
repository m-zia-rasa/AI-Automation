import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getRunDetail, isValidUuid, type RunDetail } from "@/lib/admin/data";
import { formatTime, statusClass, statusLabel } from "@/lib/admin/format";
import { requireAdmin } from "@/lib/admin/session";

export const metadata: Metadata = {
  title: "جزئیات اجرا | RASA AI Automation",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

function aiResult(run: RunDetail) {
  for (const step of run.steps) {
    if (step.name !== "llm" && step.name !== "fallback_template") continue;
    const detail = step.detail as Record<string, unknown> | null;
    const summary = typeof detail?.admin_summary === "string" ? detail.admin_summary : null;
    const message = typeof detail?.customer_message === "string" ? detail.customer_message : null;
    if (!summary || !message) continue;
    const provider = typeof detail?.provider === "string" ? detail.provider : null;
    const model = typeof detail?.model === "string" ? detail.model : null;
    return { summary, message, provider, model, fixedText: step.name === "fallback_template" };
  }
  return null;
}

export default async function RunPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!isValidUuid(id)) notFound();

  let run: RunDetail | null = null;
  let failed = false;
  try {
    run = await getRunDetail(id);
  } catch (error) {
    console.error("run detail failed", error instanceof Error ? error.message : error);
    failed = true;
  }
  if (!run && !failed) notFound();

  return (
    <main className="mx-auto max-w-3xl px-5 py-8">
      <Link href="/admin" className="text-sm text-goldsoft underline">
        ← بازگشت به پنل
      </Link>
      <h1 className="mb-4 mt-3 text-2xl font-bold">جزئیات اجرا</h1>

      {failed || !run ? (
        <p role="alert" className="rounded-xl bg-crimson/30 px-4 py-3 text-sm">
          خواندن اجرا از دیتابیس ممکن نشد.
        </p>
      ) : (
        <>
          <section className="mb-6 rounded-2xl border border-line bg-card p-4 text-sm">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-mute">وضعیت</dt>
              <dd>
                <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(run.status)}`}>{statusLabel(run.status)}</span>
              </dd>
              <dt className="text-mute">مشتری</dt>
              <dd>
                {run.tenantName} <span className="text-mute" dir="ltr">({run.tenantSlug})</span>
              </dd>
              <dt className="text-mute">رویداد</dt>
              <dd dir="ltr" className="text-right">
                {run.eventType} · {run.externalId}
              </dd>
              <dt className="text-mute">دریافت‌شده</dt>
              <dd dir="ltr" className="text-right">
                {formatTime(run.receivedAt)}
              </dd>
              <dt className="text-mute">شروع / پایان</dt>
              <dd dir="ltr" className="text-right">
                {formatTime(run.startedAt)} → {formatTime(run.finishedAt)}
              </dd>
              <dt className="text-mute">تلاش</dt>
              <dd>{run.attempt}</dd>
              {run.error ? (
                <>
                  <dt className="text-mute">خطا</dt>
                  <dd className="text-fg" dir="ltr">
                    {run.error}
                  </dd>
                </>
              ) : null}
            </dl>
          </section>

          {(() => {
            const result = aiResult(run);
            return result ? (
              <section className="mb-6 rounded-2xl border border-gold/40 bg-card p-4 text-sm">
                <h2 className="mb-1 text-lg font-semibold text-goldsoft">نتیجهٔ هوش مصنوعی</h2>
                <p className="mb-3 text-xs text-mute" dir="ltr">
                  {result.fixedText ? "fixed template (no AI)" : `${result.provider} · ${result.model}`}
                </p>
                <p className="mb-1 text-mute">خلاصه برای ادمین</p>
                <p className="mb-4 leading-7">{result.summary}</p>
                <p className="mb-1 text-mute">پیام تأیید برای مشتری</p>
                <p className="leading-7">{result.message}</p>
              </section>
            ) : null;
          })()}

          <form method="post" action={`/api/admin/runs/${run.id}/rerun`} className="mb-6">
            <button type="submit" className="rounded-lg border border-line px-3 py-1.5 text-sm text-fg hover:border-gold">
              {run.status === "queued" ? "پردازش این اجرا" : "اجرای دوباره (ساخت اجرای تازه)"}
            </button>
          </form>

          <section className="mb-6">
            <h2 className="mb-2 text-lg font-semibold text-goldsoft">مرحله‌ها</h2>
            {run.steps.length === 0 ? (
              <p className="rounded-xl border border-line bg-card px-4 py-4 text-sm text-mute">
                هنوز مرحله‌ای ثبت نشده. اگر این اجرا «در صف» است، چند ثانیه صبر کنید و صفحه را تازه کنید یا «اجرای دوباره» را بزنید.
              </p>
            ) : (
              <ol className="space-y-2">
                {run.steps.map((step) => (
                  <li key={step.position} className="rounded-xl border border-line bg-card p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {step.position}. <span dir="ltr">{step.name}</span>
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(step.status)}`}>{statusLabel(step.status)}</span>
                    </div>
                    {step.durationMs !== null ? <p className="mt-1 text-xs text-mute">{step.durationMs} ms</p> : null}
                    <pre className="mt-2 overflow-x-auto rounded-lg bg-bg p-2 text-xs" dir="ltr">
                      {JSON.stringify(step.detail, null, 2)}
                    </pre>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section>
            <h2 className="mb-2 text-lg font-semibold text-goldsoft">داده‌ٔ رویداد</h2>
            <pre className="overflow-x-auto rounded-xl border border-line bg-card p-3 text-xs" dir="ltr">
              {JSON.stringify(run.payload, null, 2)}
            </pre>
          </section>
        </>
      )}
    </main>
  );
}
