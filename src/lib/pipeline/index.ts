import { generateJson } from "../llm/client.ts";
import { recordNotification } from "../notify/db.ts";
import { notifyRun, readNotifyEnv } from "../notify/dispatch.ts";
import { claimRun, finishRun, recordStep } from "./db.ts";
import { buildPrompts, parseAiOutput } from "./order.ts";
import { processRun, type RunnerResult } from "./runner.ts";

/** The real pipeline: Supabase for storage, Gemini then Groq for the text. Never throws. */
export async function runPipeline(runId: string): Promise<RunnerResult> {
  return processRun(
    {
      claimRun,
      recordStep,
      finishRun,
      notify: async (input) => {
        const results = await notifyRun(input, readNotifyEnv());
        for (const result of results) {
          try {
            await recordNotification(input.runId, input.tenantId, result);
          } catch (error) {
            console.error("could not record notification", error instanceof Error ? error.message : error);
          }
        }
        return results;
      },
      generate: (order) => {
        const prompts = buildPrompts(order);
        return generateJson(prompts, (text) => parseAiOutput(text, order));
      },
    },
    runId,
  );
}
