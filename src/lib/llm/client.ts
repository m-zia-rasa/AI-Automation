// Free LLM client: Gemini first (several model names, because Google retires names often),
// Groq as the backup. Every failed attempt is recorded with its full error text.
// Only fetch is used, so no npm package is needed.

export type Provider = "gemini" | "groq";

export interface Attempt {
  provider: Provider;
  model: string;
  ok: boolean;
  status: number | null;
  ms: number;
  error: string | null;
}

export interface LlmEnv {
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  GEMINI_MODELS?: string;
  GROQ_MODELS?: string;
}

export interface LlmRequest {
  system: string;
  user: string;
  maxOutputTokens?: number;
}

export interface LlmOptions {
  env?: LlmEnv;
  fetchImpl?: typeof fetch;
  callTimeoutMs?: number;
  budgetMs?: number;
  /** Remembers which model worked last, so the next request does not retry dead names. */
  memory?: Partial<Record<Provider, string>>;
}

export type LlmOutcome<T> =
  | { ok: true; value: T; provider: Provider; model: string; attempts: Attempt[] }
  | { ok: false; attempts: Attempt[] };

export const DEFAULT_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.6-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
];
export const DEFAULT_GROQ_MODELS = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant"];

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta";
const GROQ_BASE = "https://api.groq.com/openai/v1";
const sharedMemory: Partial<Record<Provider, string>> = {};

function splitModels(raw: string | undefined, fallback: string[]): string[] {
  const list = (raw ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  return list.length > 0 ? list : fallback;
}

function redact(text: string, secrets: Array<string | undefined>): string {
  let out = text;
  for (const secret of secrets) if (secret && secret.length > 6) out = out.split(secret).join("[key]");
  return out.replace(/\s+/g, " ").slice(0, 500);
}

interface CallResult {
  ok: boolean;
  status: number | null;
  text: string | null;
  error: string | null;
}

async function callGemini(model: string, key: string, req: LlmRequest, fetchImpl: typeof fetch, timeoutMs: number): Promise<CallResult> {
  const response = await fetchImpl(`${GEMINI_BASE}/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "content-type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: "user", parts: [{ text: req.user }] }],
      generationConfig: { temperature: 0.4, maxOutputTokens: req.maxOutputTokens ?? 2048, responseMimeType: "application/json" },
    }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    return { ok: false, status: response.status, text: null, error: `HTTP ${response.status} ${redact(body, [key])}` };
  }
  const data = (await response.json()) as {
    candidates?: Array<{ finishReason?: string; content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    promptFeedback?: { blockReason?: string };
  };
  const candidate = data.candidates?.[0];
  const text = (candidate?.content?.parts ?? [])
    .filter((part) => !part.thought && typeof part.text === "string")
    .map((part) => part.text)
    .join("");
  if (!text.trim()) {
    const why = data.promptFeedback?.blockReason ?? candidate?.finishReason ?? "unknown";
    return { ok: false, status: response.status, text: null, error: `no text (${why})` };
  }
  return { ok: true, status: response.status, text, error: null };
}

async function callGroq(model: string, key: string, req: LlmRequest, fetchImpl: typeof fetch, timeoutMs: number): Promise<CallResult> {
  const response = await fetchImpl(`${GROQ_BASE}/chat/completions`, {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.4,
      max_tokens: req.maxOutputTokens ?? 1200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    return { ok: false, status: response.status, text: null, error: `HTTP ${response.status} ${redact(body, [key])}` };
  }
  const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = data.choices?.[0]?.message?.content ?? "";
  if (!text.trim()) return { ok: false, status: response.status, text: null, error: "no text" };
  return { ok: true, status: response.status, text, error: null };
}

/**
 * Asks the models one after another until one answer passes `parse` (which must throw when the
 * answer is unusable). Returns every attempt, so failures are never lost.
 */
export async function generateJson<T>(req: LlmRequest, parse: (text: string) => T, opts: LlmOptions = {}): Promise<LlmOutcome<T>> {
  const env: LlmEnv = opts.env ?? {
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    GROQ_API_KEY: process.env.GROQ_API_KEY,
    GEMINI_MODELS: process.env.GEMINI_MODELS,
    GROQ_MODELS: process.env.GROQ_MODELS,
  };
  const fetchImpl = opts.fetchImpl ?? fetch;
  const callTimeoutMs = opts.callTimeoutMs ?? 15_000;
  const budgetMs = opts.budgetMs ?? 40_000;
  const memory = opts.memory ?? sharedMemory;

  const candidates: Array<{ provider: Provider; model: string; key: string }> = [];
  const addAll = (provider: Provider, models: string[], key: string | undefined) => {
    if (!key) return;
    const remembered = memory[provider];
    const ordered = remembered && models.includes(remembered) ? [remembered, ...models.filter((m) => m !== remembered)] : models;
    for (const model of ordered) candidates.push({ provider, model, key });
  };
  addAll("gemini", splitModels(env.GEMINI_MODELS, DEFAULT_GEMINI_MODELS), env.GEMINI_API_KEY);
  addAll("groq", splitModels(env.GROQ_MODELS, DEFAULT_GROQ_MODELS), env.GROQ_API_KEY);

  const attempts: Attempt[] = [];
  if (candidates.length === 0) {
    return { ok: false, attempts: [{ provider: "gemini", model: "-", ok: false, status: null, ms: 0, error: "no API key is configured (GEMINI_API_KEY / GROQ_API_KEY)" }] };
  }

  const started = Date.now();
  for (const candidate of candidates) {
    if (Date.now() - started > budgetMs) {
      attempts.push({ provider: candidate.provider, model: candidate.model, ok: false, status: null, ms: 0, error: "skipped: time budget used up" });
      break;
    }
    const t0 = Date.now();
    let result: CallResult;
    try {
      result =
        candidate.provider === "gemini"
          ? await callGemini(candidate.model, candidate.key, req, fetchImpl, callTimeoutMs)
          : await callGroq(candidate.model, candidate.key, req, fetchImpl, callTimeoutMs);
    } catch (error) {
      const name = error instanceof Error ? error.name : "Error";
      const message = error instanceof Error ? error.message : String(error);
      result = { ok: false, status: null, text: null, error: redact(`${name}: ${message}`, [candidate.key]) };
    }

    let error = result.error;
    let value: T | undefined;
    let parsed = false;
    if (result.ok && result.text !== null) {
      try {
        value = parse(result.text);
        parsed = true;
      } catch (parseError) {
        error = `unusable answer: ${parseError instanceof Error ? parseError.message : String(parseError)}`.slice(0, 300);
      }
    }
    attempts.push({ provider: candidate.provider, model: candidate.model, ok: parsed, status: result.status, ms: Date.now() - t0, error: parsed ? null : error });
    if (parsed) {
      memory[candidate.provider] = candidate.model;
      return { ok: true, value: value as T, provider: candidate.provider, model: candidate.model, attempts };
    }
  }
  return { ok: false, attempts };
}
