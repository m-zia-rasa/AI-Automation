import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ADMIN_COOKIE, requestIsSameOrigin, verifyAdminToken } from "./auth.ts";

/** For admin pages: sends the visitor to the login page unless they are a signed-in admin. */
export async function requireAdmin(): Promise<{ email: string }> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const admin = token ? await verifyAdminToken(token) : null;
  if (!admin) redirect("/admin/login");
  return admin;
}

/** For admin POST routes: same-site request AND a valid admin cookie, otherwise null. */
export async function adminFromRequest(request: Request): Promise<{ email: string } | null> {
  if (!requestIsSameOrigin(request)) return null;
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  return token ? verifyAdminToken(token) : null;
}
