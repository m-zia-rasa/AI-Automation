// Admin sign-in with Supabase Auth, using only fetch (no extra npm package).
// Flow: the login route sends email + password to Supabase Auth; the returned access token
// goes into an httpOnly cookie. On every admin request the token is checked again with Supabase,
// and the e-mail must be in the ADMIN_EMAILS allow-list (so open sign-ups can never become admins).

export const ADMIN_COOKIE = "rasa_admin";

export function parseAdminEmails(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function isAllowedAdmin(email: string | null | undefined, allowed: string[]): boolean {
  if (!email) return false;
  return allowed.includes(email.trim().toLowerCase());
}

/** Form posts must come from this same site (basic CSRF protection). */
export function isSameOrigin(input: { origin: string | null; host: string | null }): boolean {
  if (!input.origin || !input.host) return false;
  try {
    return new URL(input.origin).host === input.host;
  } catch {
    return false;
  }
}

export function requestHost(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-host");
  const host = forwarded ?? headers.get("host");
  return host ? host.split(",")[0].trim() : null;
}

export function originOf(request: Request): string {
  const host = requestHost(request.headers);
  if (!host) return new URL(request.url).origin;
  const forwardedProto = request.headers.get("x-forwarded-proto");
  const proto = forwardedProto ? forwardedProto.split(",")[0].trim() : host.startsWith("localhost") ? "http" : "https";
  return `${proto}://${host}`;
}

export function requestIsSameOrigin(request: Request): boolean {
  return isSameOrigin({ origin: request.headers.get("origin"), host: requestHost(request.headers) });
}

function authEnv(): { url: string; key: string } {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL or SUPABASE_PUBLISHABLE_KEY is not set");
  return { url: url.replace(/\/+$/, ""), key };
}

export type SignInResult =
  | { ok: true; accessToken: string; expiresIn: number; email: string }
  | { ok: false; reason: "invalid" | "unavailable" };

export async function signInWithPassword(email: string, password: string): Promise<SignInResult> {
  try {
    const { url, key } = authEnv();
    const response = await fetch(`${url}/auth/v1/token?grant_type=password`, {
      method: "POST",
      headers: { apikey: key, "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (response.status === 400 || response.status === 401 || response.status === 422) {
      return { ok: false, reason: "invalid" };
    }
    if (!response.ok) return { ok: false, reason: "unavailable" };
    const data = (await response.json()) as {
      access_token?: string;
      expires_in?: number;
      user?: { email?: string };
    };
    if (!data.access_token || !data.user?.email) return { ok: false, reason: "unavailable" };
    return {
      ok: true,
      accessToken: data.access_token,
      expiresIn: typeof data.expires_in === "number" && data.expires_in > 0 ? data.expires_in : 3600,
      email: data.user.email,
    };
  } catch (error) {
    console.error("admin sign-in failed", error instanceof Error ? error.message : error);
    return { ok: false, reason: "unavailable" };
  }
}

/** Asks Supabase whether the token is valid. Any problem means "not signed in". */
export async function getUserFromToken(token: string): Promise<{ id: string; email: string } | null> {
  try {
    const { url, key } = authEnv();
    const response = await fetch(`${url}/auth/v1/user`, {
      headers: { apikey: key, authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { id?: string; email?: string };
    if (!data.id || !data.email) return null;
    return { id: data.id, email: data.email };
  } catch {
    return null;
  }
}

export async function verifyAdminToken(token: string): Promise<{ email: string } | null> {
  const allowed = parseAdminEmails(process.env.ADMIN_EMAILS);
  if (allowed.length === 0) return null;
  const user = await getUserFromToken(token);
  if (!user || !isAllowedAdmin(user.email, allowed)) return null;
  return { email: user.email };
}
