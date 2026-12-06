import { rest } from "../events/store.ts";
import type { ChannelResult } from "./types.ts";

export async function recordNotification(runId: string, tenantId: string, result: ChannelResult): Promise<void> {
  await rest("notifications", {
    method: "POST",
    prefer: "return=minimal",
    body: JSON.stringify({ run_id: runId, tenant_id: tenantId, channel: result.channel, status: result.status, error: result.error ? result.error.slice(0, 500) : null }),
  });
}
