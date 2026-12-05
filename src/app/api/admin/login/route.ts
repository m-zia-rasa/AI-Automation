import { NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  isAllowedAdmin,
  originOf,
  parseAdminEmails,
  requestIsSameOrigin,
  signInWithPassword,
} from "@/lib/admin/auth";
import { RateLimiter } from "@/lib/events/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const limiter = new RateLimiter(10, 60_000);

export async function POST(request: Request) {
  const origin = originOf(request);
  const back = (code: string) => NextResponse.redirect(new URL(`/admin/login?error=${code}`, origin), 303);

  if (!requestIsSameOrigin(request)) return back("origin");

  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() : "unknown";
  if (!limiter.check(ip).allowed) return back("limit");

  const allowed = parseAdminEmails(process.env.ADMIN_EMAILS);
  if (allowed.length === 0) return back("unconfigured");

  const form = await request.formData();
  const email = String(form.get("email") ?? "").trim();
  const password = String(form.get("password") ?? "");
  if (!email || !password || email.length > 254 || password.length > 200) return back("invalid");

  const result = await signInWithPassword(email, password);
  if (!result.ok) return back(result.reason === "invalid" ? "invalid" : "unavailable");
  if (!isAllowedAdmin(result.email, allowed)) return back("denied");

  const response = NextResponse.redirect(new URL("/admin", origin), 303);
  response.cookies.set(ADMIN_COOKIE, result.accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: result.expiresIn,
  });
  return response;
}
