import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createRerun, findRetryCandidates } from "@/lib/pipeline/db";
import { runPipeline } from "@/lib/pipeline";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function authorised(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false; // without a secret nobody may call this
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${secret}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/**
 * Daily job (Vercel Cron, once a day on the free plan): picks up stuck runs and failed / degraded runs
 * that still have attempts left. Because it reads the database, it also keeps the free Supabase project awake.
 */
export async function GET(request: Request) {
  if (!authorised(request)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });

  const started = Date.now();
  try {
    const candidates = await findRetryCandidates();
    const processed: Array<{ run: string; outcome: string }> = [];
    for (const candidate of candidates) {
      if (processed.length >= 5 || Date.now() - started > 40_000) break;
      let runId = candidate.id;
      if (candidate.mode === "rerun") {
        const created = await createRerun(candidate.id);
        if (!created.ok) {
          processed.push({ run: candidate.id, outcome: `skipped: ${created.reason}` });
          continue;
        }
        runId = created.runId;
      }
      processed.push({ run: runId, outcome: await runPipeline(runId) });
    }
    return NextResponse.json({ ok: true, candidates: candidates.length, processed });
  } catch (error) {
    console.error("retry job failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
