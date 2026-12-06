import type { OrderAi, OrderData } from "../pipeline/order.ts";

export type Channel = "telegram" | "email" | "whatsapp";

export interface ChannelResult {
  channel: Channel;
  status: "sent" | "failed" | "skipped";
  error: string | null;
}

export interface NotifyInput {
  runId: string;
  tenantId: string;
  tenantName: string;
  settings: unknown;
  kind: "order" | "failed";
  runStatus: "succeeded" | "degraded" | "failed";
  order: OrderData | null;
  ai: OrderAi | null;
  usedFallback: boolean;
  error: string | null;
}
