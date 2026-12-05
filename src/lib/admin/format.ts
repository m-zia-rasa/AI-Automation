export function formatTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kabul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

const LABELS: Record<string, string> = {
  queued: "در صف",
  running: "در حال اجرا",
  succeeded: "موفق",
  degraded: "کم‌کیفیت",
  failed: "ناموفق",
  ok: "درست",
  error: "خطا",
  skipped: "رد شد",
};

export function statusLabel(status: string): string {
  return LABELS[status] ?? status;
}

export function statusClass(status: string): string {
  if (status === "succeeded" || status === "ok") return "bg-turq/20 text-turq";
  if (status === "failed" || status === "error") return "bg-crimson/30 text-fg";
  if (status === "degraded") return "bg-gold/20 text-goldsoft";
  return "bg-line/60 text-mute";
}
