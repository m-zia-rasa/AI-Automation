export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STYLE = `
body{margin:0;background:#0b1633;color:#f1e9d6;font-family:'Vazirmatn Variable','Vazirmatn',system-ui,sans-serif;line-height:1.8}
main{max-width:640px;margin:0 auto;padding:32px 20px}
h1{font-size:1.4rem;color:#e6cf86;margin:0 0 16px}
.card{background:#12214a;border:1px solid #2a3b6b;border-radius:14px;padding:18px;margin:14px 0}
code,pre{direction:ltr;text-align:left;display:block;background:#0b1633;border:1px solid #2a3b6b;border-radius:10px;padding:12px;overflow-x:auto;word-break:break-all;white-space:pre-wrap;font-size:.9rem}
a{color:#e6cf86}
.ok{color:#5fd0c8}.bad{color:#ff8a9a}.warn{color:#e6cf86}
`;

/** A small standalone page for one-off admin answers (shown secret, test result, errors). Never cached. */
export function htmlResponse(title: string, bodyHtml: string, status = 200): Response {
  const html = `<!doctype html><html lang="fa-AF" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${escapeHtml(title)}</title><style>${STYLE}</style></head><body><main><h1>${escapeHtml(title)}</h1>${bodyHtml}<p><a href="/admin">← بازگشت به پنل</a></p></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    },
  });
}
