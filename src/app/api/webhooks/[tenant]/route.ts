import { NextResponse, after } from "next/server";
import { handleWebhook } from "@/lib/events/handler";
import { RateLimiter } from "@/lib/events/rate-limit";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER } from "@/lib/events/signature";
import { createRun, deleteEvent, getTenant, insertEvent } from "@/lib/events/store";
import { runPipeline } from "@/lib/pipeline";
import { decryptSecret } from "@/lib/tenants/crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const limiter = new RateLimiter(60, 60_000);

export async function POST(request: Request, context: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await context.params;
  const forwarded = request.headers.get("x-forwarded-for");
  const ip = forwarded ? forwarded.split(",")[0].trim() : "unknown";
  const length = Number(request.headers.get("content-length"));

  try {
    const body = await request.text();
    const result = await handleWebhook(
      {
        getTenant,
        insertEvent,
        createRun,
        deleteEvent,
        decryptSecret: (encrypted, slug) => decryptSecret(encrypted, slug, process.env.TENANT_SECRET_KEY),
        limiter,
      },
      {
        slug: tenant,
        ip,
        timestamp: request.headers.get(TIMESTAMP_HEADER),
        signature: request.headers.get(SIGNATURE_HEADER),
        contentLength: Number.isFinite(length) && length > 0 ? length : null,
        body,
      },
    );
    // A new run was queued: process it after the answer has been sent (the shop never waits for the AI).
    const runId = result.status === 202 && typeof result.body.run_id === "string" ? result.body.run_id : null;
    if (runId) {
      try {
        after(() => runPipeline(runId));
      } catch (error) {
        console.error("could not schedule the pipeline", error instanceof Error ? error.message : error);
      }
    }
    return NextResponse.json(result.body, { status: result.status, headers: result.headers });
  } catch (error) {
    // Details go to the Vercel log only; the caller sees a generic answer.
    console.error("webhook failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
