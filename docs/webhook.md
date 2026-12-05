# Webhook protocol (stage 3)

Endpoint: `POST /api/webhooks/<tenant-slug>`  (example: `/api/webhooks/zeb-hazaragi`)

Headers
- `content-type: application/json`
- `x-rasa-timestamp`: unix time in seconds
- `x-rasa-signature`: `v1=` + hex(HMAC-SHA256(secret, `<timestamp>.<raw body>`))

Body (max 64 KB)
```json
{ "event_id": "order-1001", "type": "order.created", "data": { } }
```

Answers
- 202 accepted (a queued run was created)
- 200 duplicate (same tenant + event_id already stored; nothing is processed again)
- 400 malformed event, 401 bad/old signature or unknown tenant, 413 too large, 429 too many requests, 500 internal error

The signature must be computed on the exact bytes that are sent. Requests older or newer than 5 minutes are rejected.
Each tenant has its own secret, stored encrypted (AES-256-GCM) in `tenants.webhook_secret_enc`.
