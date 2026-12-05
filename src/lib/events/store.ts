// Tiny Supabase REST (PostgREST) client using fetch, so no extra npm package is needed.
// Server-side only: it uses the secret key that bypasses RLS.

interface SupabaseEnv {
  url: string;
  key: string;
}

function readEnv(): SupabaseEnv {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY is not set");
  return { url: url.replace(/\/+$/, ""), key };
}

export async function rest(path: string, init: RequestInit & { prefer?: string } = {}): Promise<Response> {
  const { url, key } = readEnv();
  const headers: Record<string, string> = {
    apikey: key,
    "content-type": "application/json",
  };
  // Legacy service_role keys are JWTs and go in Authorization too; new sb_secret_ keys do not.
  if (key.startsWith("eyJ")) headers.authorization = `Bearer ${key}`;
  if (init.prefer) headers.prefer = init.prefer;
  const response = await fetch(`${url}/rest/v1/${path}`, {
    method: init.method,
    body: init.body,
    headers,
    signal: AbortSignal.timeout(5000),
    cache: "no-store",
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new Error(`Supabase ${init.method ?? "GET"} ${path.split("?")[0]} failed: ${response.status} ${text.slice(0, 300)}`);
  }
  return response;
}

export async function getTenant(slug: string) {
  const response = await rest(
    `tenants?slug=eq.${encodeURIComponent(slug)}&select=id,slug,active,webhook_secret_enc&limit=1`,
  );
  const rows = (await response.json()) as Array<{
    id: string;
    slug: string;
    active: boolean;
    webhook_secret_enc: string | null;
  }>;
  const row = rows[0];
  if (!row) return null;
  return { id: row.id, slug: row.slug, active: row.active, webhookSecretEnc: row.webhook_secret_enc };
}

export async function insertEvent(input: {
  tenantId: string;
  externalId: string;
  type: string;
  payload: Record<string, unknown>;
}) {
  const response = await rest("events?on_conflict=tenant_id,external_id", {
    method: "POST",
    prefer: "resolution=ignore-duplicates,return=representation",
    body: JSON.stringify({
      tenant_id: input.tenantId,
      external_id: input.externalId,
      type: input.type,
      payload: input.payload,
    }),
  });
  const rows = (await response.json()) as Array<{ id: string }>;
  return rows[0] ? { id: rows[0].id } : null;
}

export async function createRun(input: { tenantId: string; eventId: string }) {
  const response = await rest("runs", {
    method: "POST",
    prefer: "return=representation",
    body: JSON.stringify({ tenant_id: input.tenantId, event_id: input.eventId }),
  });
  const rows = (await response.json()) as Array<{ id: string }>;
  if (!rows[0]) throw new Error("Run was not created");
  return { id: rows[0].id };
}

export async function deleteEvent(eventId: string) {
  await rest(`events?id=eq.${encodeURIComponent(eventId)}`, { method: "DELETE" });
}
