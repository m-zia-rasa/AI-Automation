/** Temporary landing page (stage 1). The admin panel arrives in stage 5 and the public live feed in stage 8. */
export default function Home() {
  return (
    <main className="min-h-screen flex items-center justify-center px-4 py-16">
      <div className="max-w-xl w-full rounded-2xl border border-line bg-card p-8 text-center">
        <p className="latin-display text-gold text-sm tracking-[0.3em] mb-3">RASA · AI AUTOMATION</p>
        <h1 className="text-2xl font-bold mb-3">اتوماسیون هوشمند رسا</h1>
        <p className="text-mute text-sm leading-relaxed mb-6">
          سرویس مستقل اتوماسیون با هوش مصنوعی. این نسخه فقط پایهٔ پروژه است؛ دریافت رویداد، پردازش و پنل مدیریت
          در مرحله‌های بعد اضافه می‌شوند.
        </p>
        <a
          href="/api/health"
          className="inline-flex items-center justify-center px-6 py-2.5 rounded-sm bg-gold text-bg font-bold text-sm hover:bg-goldsoft transition-colors"
        >
          بررسی سلامت سرویس
        </a>
      </div>
    </main>
  );
}
