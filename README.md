# RASA AI Automation

A standalone, multi-tenant AI automation service (sample work #3 of RASA Software & AI Solutions).
An event arrives through a signed webhook, an LLM writes a summary and a confirmation message, the admin is notified
(Telegram, email and WhatsApp, each optional per tenant) and every run is logged.

First tenant: the Zeb Hazaragi demo shop. The shop only sends a webhook; if this service is down the shop is not affected.

## Status

Stages 0-2 of 9 done: project base, `/api/health` probe, and the independent Supabase database (schema in `supabase/migrations`). Webhook intake, AI and notifications are not built yet.

## Layout

```
src/app/api/health      liveness probe
src/lib/tenants         tenant config and secrets (stage 2-3)
src/lib/events          webhook verification and storage (stage 3)
src/lib/pipeline        run steps and retries (stage 6-7)
src/lib/llm             Gemini with fallback models, Groq as backup (stage 6)
src/lib/notify          Telegram / email / WhatsApp channels (stage 7)
supabase/migrations     SQL for the independent Supabase project (stage 2)
```

## Rules

- Zero cost: free APIs and free tiers only.
- No keys in the repository. See `.env.example` for the variable names; values live in Vercel Environment Variables.
- Event-driven (webhook). Vercel free allows one cron per day, so cron is only used for retrying failed runs.

## Develop

```
npm install
npm run dev
npm run type-check
```
