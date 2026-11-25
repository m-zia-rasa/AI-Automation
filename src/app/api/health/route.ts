import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Liveness probe. It deliberately touches no database and no secret. */
export function GET() {
  return NextResponse.json(
    { ok: true, service: "ai-automation", stage: 1, time: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
