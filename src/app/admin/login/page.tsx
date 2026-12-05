import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "ورود ادمین | RASA AI Automation",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

const MESSAGES: Record<string, string> = {
  invalid: "ایمیل یا رمز درست نیست.",
  denied: "این حساب اجازهٔ ورود به پنل را ندارد.",
  unavailable: "سرویس ورود الان در دسترس نیست. کمی بعد دوباره تلاش کنید.",
  limit: "تلاش‌ها زیاد بود. یک دقیقه صبر کنید.",
  origin: "درخواست از همین سایت نبود. صفحه را تازه کنید و دوباره بزنید.",
  unconfigured: "پنل هنوز تنظیم نشده است (ADMIN_EMAILS در Vercel نیست).",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const message = error ? (MESSAGES[error] ?? "ورود ناموفق بود.") : null;

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-10">
      <p className="latin-display mb-2 text-sm tracking-widest text-goldsoft">RASA · AI AUTOMATION</p>
      <h1 className="mb-6 text-2xl font-bold text-fg">ورود به پنل ادمین</h1>
      <form method="post" action="/api/admin/login" className="space-y-4 rounded-2xl border border-line bg-card p-5">
        {message ? (
          <p role="alert" className="rounded-lg bg-crimson/30 px-3 py-2 text-sm text-fg">
            {message}
          </p>
        ) : null}
        <label className="block text-sm text-mute">
          ایمیل
          <input
            name="email"
            type="email"
            required
            autoComplete="username"
            dir="ltr"
            className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-fg"
          />
        </label>
        <label className="block text-sm text-mute">
          رمز
          <input
            name="password"
            type="password"
            required
            autoComplete="current-password"
            dir="ltr"
            className="mt-1 w-full rounded-lg border border-line bg-bg px-3 py-2 text-fg"
          />
        </label>
        <button type="submit" className="w-full rounded-lg bg-gold px-4 py-2 font-semibold text-bg">
          ورود
        </button>
      </form>
    </main>
  );
}
