import { NextResponse } from "next/server";
import { ADMIN_COOKIE, originOf, requestIsSameOrigin } from "@/lib/admin/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = originOf(request);
  const response = NextResponse.redirect(new URL("/admin/login", origin), 303);
  if (requestIsSameOrigin(request)) response.cookies.delete(ADMIN_COOKIE);
  return response;
}
