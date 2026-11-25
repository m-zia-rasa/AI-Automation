import React from "react";
import type { Metadata, Viewport } from "next";
import "@fontsource-variable/vazirmatn";
import "@fontsource/cormorant-garamond/500.css";
import "@fontsource/cormorant-garamond/600.css";
import "@fontsource/cormorant-garamond/700.css";
import "../styles/globals.css";

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#0b1633",
};

export const metadata: Metadata = {
  title: "اتوماسیون هوشمند رسا | RASA AI Automation",
  description:
    "سرویس اتوماسیون با هوش مصنوعی برای کسب‌وکارها: رویداد می‌آید، خلاصه و پیام تأیید ساخته می‌شود، مدیر خبردار می‌شود و همه‌چیز ثبت می‌شود. (نمونه‌کار / Sample work)",
  applicationName: "RASA AI Automation",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fa-AF" dir="rtl">
      <body
        style={
          {
            "--font-body": "'Vazirmatn Variable', 'Vazirmatn', system-ui, sans-serif",
            "--font-display": "'Cormorant Garamond', Georgia, serif",
          } as React.CSSProperties
        }
      >
        {children}
      </body>
    </html>
  );
}
