import type { Metadata } from "next";
import Link from "next/link";
import { listTenants, recentRuns, type RunSummary, type TenantSummary } from "@/lib/admin/data";
import { formatTime, statusClass, statusLabel } from "@/lib/admin/format";
import { requireAdmin } from "@/lib/admin/session";

export const metadata: Metadata = {
  title: "پنل ادمین | RASA AI Automation",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const buttonClass = "rounded-lg border border-line px-3 py-1.5 text-sm text-fg hover:border-gold";

export default async function AdminPage() {
  const admin = await requireAdmin();

  let tenants: TenantSummary[] = [];
  let runs: RunSummary[] = [];
  let failure: string | null = null;
  try {
    [tenants, runs] = await Promise.all([listTenants(), recentRuns(20)]);
  } catch (error) {
    console.error("admin data failed", error instanceof Error ? error.message : error);
    failure =
      "دیتابیس جواب نداد. اگر پروژهٔ رایگان Supabase چند روز استفاده نشده باشد خودکار خاموش می‌شود؛ در داشبورد Supabase «Restore project» را بزنید.";
  }

  return (
    <main className="mx-auto max-w-4xl px-5 py-8">
      <header className="mb-8 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="latin-display text-sm tracking-widest text-goldsoft">RASA · AI AUTOMATION</p>
          <h1 className="text-2xl font-bold">پنل ادمین</h1>
          <p className="text-sm text-mute" dir="ltr">
            {admin.email}
          </p>
        </div>
        <form method="post" action="/api/admin/logout">
          <button type="submit" className={buttonClass}>
            خروج
          </button>
        </form>
      </header>

      {failure ? (
        <p role="alert" className="mb-6 rounded-xl bg-crimson/30 px-4 py-3 text-sm">
          {failure}
        </p>
      ) : null}

      <section className="mb-10">
        <h2 className="mb-3 text-lg font-semibold text-goldsoft">مشتری‌ها (tenant)</h2>
        <p className="mb-3 text-xs text-mute">
          کلیدهای اطلاع‌رسانی در Vercel: تلگرام {process.env.TELEGRAM_BOT_TOKEN ? "✓" : "✗ (TELEGRAM_BOT_TOKEN)"} · ایمیل{" "}
          {process.env.RESEND_API_KEY ? "✓" : "✗ (RESEND_API_KEY)"} · هوش مصنوعی {process.env.GEMINI_API_KEY ? "✓" : "✗ (GEMINI_API_KEY)"}
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          {tenants.map((tenant) => (
            <article key={tenant.slug} className="rounded-2xl border border-line bg-card p-4">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{tenant.name}</h3>
                  <p className="text-xs text-mute" dir="ltr">
                    {tenant.slug}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-xs ${tenant.active ? "bg-turq/20 text-turq" : "bg-line/60 text-mute"}`}
                >
                  {tenant.active ? "فعال" : "غیرفعال"}
                </span>
              </div>
              <p className="mb-3 text-sm text-mute">
                راز webhook: {tenant.hasSecret ? "ساخته شده ✓" : "هنوز ساخته نشده"}
              </p>

              <div className="space-y-3">
                <form method="post" action={`/api/admin/tenants/${tenant.slug}/secret`} className="space-y-2">
                  {tenant.hasSecret ? (
                    <label className="flex items-center gap-2 text-xs text-mute">
                      <input type="checkbox" name="confirm" value="yes" required />
                      تأیید می‌کنم: راز قبلی باطل شود
                    </label>
                  ) : null}
                  <button type="submit" className={buttonClass}>
                    {tenant.hasSecret ? "تعویض راز webhook" : "ساخت راز webhook"}
                  </button>
                </form>

                <form method="post" action={`/api/admin/tenants/${tenant.slug}/test`} className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    name="kind"
                    value="ping"
                    disabled={!tenant.hasSecret || !tenant.active}
                    className={`${buttonClass} disabled:opacity-40`}
                  >
                    رویداد آزمایشی ساده
                  </button>
                  <button
                    type="submit"
                    name="kind"
                    value="order"
                    disabled={!tenant.hasSecret || !tenant.active}
                    className={`${buttonClass} disabled:opacity-40`}
                  >
                    سفارش آزمایشی (با AI)
                  </button>
                </form>

                <details className="rounded-lg border border-line p-3">
                  <summary className="cursor-pointer text-sm text-goldsoft">تنظیم اطلاع‌رسانی به ادمین</summary>
                  <form method="post" action={`/api/admin/tenants/${tenant.slug}/notify-settings`} className="mt-3 space-y-3 text-sm">
                    <div className="space-y-1">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" name="telegram_enabled" defaultChecked={tenant.telegramEnabled} />
                        تلگرام
                      </label>
                      <input
                        name="telegram_chat_id"
                        defaultValue={tenant.telegramChatId}
                        placeholder="شناسهٔ چت تلگرام (فقط عدد)"
                        dir="ltr"
                        inputMode="numeric"
                        className="w-full rounded-lg border border-line bg-bg px-3 py-1.5"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" name="email_enabled" defaultChecked={tenant.emailEnabled} />
                        ایمیل
                      </label>
                      <input
                        name="email_to"
                        type="email"
                        defaultValue={tenant.emailTo}
                        placeholder="ایمیل ادمین"
                        dir="ltr"
                        className="w-full rounded-lg border border-line bg-bg px-3 py-1.5"
                      />
                    </div>
                    <button type="submit" className={buttonClass}>
                      ذخیرهٔ تنظیمات
                    </button>
                  </form>
                  <form method="post" action={`/api/admin/tenants/${tenant.slug}/notify-test`} className="mt-2">
                    <button type="submit" className={buttonClass}>
                      ارسال پیام آزمایشی
                    </button>
                  </form>
                </details>

                <form method="post" action={`/api/admin/tenants/${tenant.slug}/active`}>
                  <input type="hidden" name="active" value={tenant.active ? "false" : "true"} />
                  <button type="submit" className={buttonClass}>
                    {tenant.active ? "غیرفعال کردن" : "فعال کردن"}
                  </button>
                </form>
              </div>
            </article>
          ))}
          {tenants.length === 0 && !failure ? <p className="text-sm text-mute">مشتری‌ای ثبت نشده است.</p> : null}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-goldsoft">آخرین اجراها</h2>
        {runs.length === 0 ? (
          <p className="rounded-xl border border-line bg-card px-4 py-6 text-center text-sm text-mute">
            هنوز اجرایی ثبت نشده. «ارسال رویداد آزمایشی» را بزنید.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-line bg-card">
            <table className="w-full text-sm">
              <thead className="text-mute">
                <tr className="border-b border-line text-right">
                  <th className="px-3 py-2 font-medium">زمان</th>
                  <th className="px-3 py-2 font-medium">مشتری</th>
                  <th className="px-3 py-2 font-medium">رویداد</th>
                  <th className="px-3 py-2 font-medium">وضعیت</th>
                  <th className="px-3 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr key={run.id} className="border-b border-line/50 last:border-0">
                    <td className="px-3 py-2" dir="ltr">
                      {formatTime(run.startedAt)}
                    </td>
                    <td className="px-3 py-2">{run.tenantName}</td>
                    <td className="px-3 py-2" dir="ltr">
                      {run.eventType}
                    </td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-xs ${statusClass(run.status)}`}>{statusLabel(run.status)}</span>
                    </td>
                    <td className="px-3 py-2">
                      <Link href={`/admin/runs/${run.id}`} className="text-goldsoft underline">
                        جزئیات
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}
