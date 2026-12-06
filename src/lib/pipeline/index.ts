import { generateJson } from "../llm/client.ts";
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
      generate: (order) => {
        const prompts = buildPrompts(order);
        return generateJson(prompts, (text) => parseAiOutput(text, order));
      },
    },
    runId,
  );
}
