import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import {
  getUserFromToken,
  isAllowedAdmin,
  isSameOrigin,
  originOf,
  parseAdminEmails,
  requestIsSameOrigin,
  signInWithPassword,
  verifyAdminToken,
} from "./auth.ts";

const realFetch = globalThis.fetch;
let calls: Array<{ url: string; init: RequestInit | undefined }> = [];

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  calls = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

beforeEach(() => {
  process.env.SUPABASE_URL = "https://example.supabase.co/";
  process.env.SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";
  process.env.ADMIN_EMAILS = " Boss@Example.com , second@example.com ";
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("admin e-mail list: trimmed, lower-case, empty entries dropped", () => {
  assert.deepEqual(parseAdminEmails(" A@x.com, ,b@x.com "), ["a@x.com", "b@x.com"]);
  assert.deepEqual(parseAdminEmails(undefined), []);
  assert.deepEqual(parseAdminEmails(""), []);
});

test("allow-list check is case-insensitive and refuses empty input", () => {
  const list = parseAdminEmails("boss@example.com");
  assert.equal(isAllowedAdmin("BOSS@example.com", list), true);
  assert.equal(isAllowedAdmin("other@example.com", list), false);
  assert.equal(isAllowedAdmin(null, list), false);
  assert.equal(isAllowedAdmin("boss@example.com", []), false);
});

test("same-origin check", () => {
  assert.equal(isSameOrigin({ origin: "https://site.vercel.app", host: "site.vercel.app" }), true);
  assert.equal(isSameOrigin({ origin: "https://evil.example", host: "site.vercel.app" }), false);
  assert.equal(isSameOrigin({ origin: null, host: "site.vercel.app" }), false);
  assert.equal(isSameOrigin({ origin: "null", host: "site.vercel.app" }), false);
  assert.equal(isSameOrigin({ origin: "https://site.vercel.app", host: null }), false);
});

test("origin helpers read forwarded headers", () => {
  const request = new Request("http://internal/x", {
    method: "POST",
    headers: { "x-forwarded-host": "shop.example.com", "x-forwarded-proto": "https", origin: "https://shop.example.com" },
  });
  assert.equal(originOf(request), "https://shop.example.com");
  assert.equal(requestIsSameOrigin(request), true);
  const evil = new Request("http://internal/x", { method: "POST", headers: { host: "shop.example.com", origin: "https://evil.example" } });
  assert.equal(requestIsSameOrigin(evil), false);
});

test("sign-in: success returns token and e-mail, request goes to Supabase Auth", async () => {
  mockFetch(() => Response.json({ access_token: "tok", expires_in: 1800, user: { email: "boss@example.com" } }));
  const result = await signInWithPassword("boss@example.com", "pw");
  assert.deepEqual(result, { ok: true, accessToken: "tok", expiresIn: 1800, email: "boss@example.com" });
  assert.equal(calls[0].url, "https://example.supabase.co/auth/v1/token?grant_type=password");
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.apikey, "sb_publishable_test");
});

test("sign-in: wrong password is 'invalid', server trouble is 'unavailable'", async () => {
  mockFetch(() => Response.json({ error: "invalid_grant" }, { status: 400 }));
  assert.deepEqual(await signInWithPassword("a@b.c", "x"), { ok: false, reason: "invalid" });
  mockFetch(() => new Response("boom", { status: 503 }));
  assert.deepEqual(await signInWithPassword("a@b.c", "x"), { ok: false, reason: "unavailable" });
  mockFetch(() => {
    throw new Error("network down");
  });
  assert.deepEqual(await signInWithPassword("a@b.c", "x"), { ok: false, reason: "unavailable" });
});

test("token check: valid token gives the user, anything else gives null", async () => {
  mockFetch(() => Response.json({ id: "u1", email: "boss@example.com" }));
  assert.deepEqual(await getUserFromToken("tok"), { id: "u1", email: "boss@example.com" });
  const headers = calls[0].init?.headers as Record<string, string>;
  assert.equal(headers.authorization, "Bearer tok");
  mockFetch(() => new Response("{}", { status: 401 }));
  assert.equal(await getUserFromToken("bad"), null);
  mockFetch(() => {
    throw new Error("down");
  });
  assert.equal(await getUserFromToken("tok"), null);
});

test("admin check: valid user outside the allow-list is refused, empty allow-list refuses everyone", async () => {
  mockFetch(() => Response.json({ id: "u1", email: "BOSS@example.com" }));
  assert.deepEqual(await verifyAdminToken("tok"), { email: "BOSS@example.com" });
  mockFetch(() => Response.json({ id: "u2", email: "stranger@example.com" }));
  assert.equal(await verifyAdminToken("tok"), null);
  process.env.ADMIN_EMAILS = "";
  mockFetch(() => Response.json({ id: "u1", email: "boss@example.com" }));
  assert.equal(await verifyAdminToken("tok"), null);
  assert.equal(calls.length, 0, "no Supabase call is needed when nobody is allowed");
});
