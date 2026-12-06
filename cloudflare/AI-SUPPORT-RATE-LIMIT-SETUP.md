# AI Support Worker rate-limit configuration

The deployed Worker name is `gemeni-api-key` (the existing endpoint used by the app).

## Limits

- `AI_SUPPORT_IP_LIMITER`: 10 requests per IP per 60 seconds.
- `AI_SUPPORT_USER_LIMITER`: 20 requests per authenticated Firebase UID per 60 seconds.
- The endpoint rejects request bodies larger than 16 KiB.
- Missing or unavailable limiter bindings fail closed with HTTP 503; exhausted quotas return HTTP 429.

The Wrangler configuration keeps the existing Worker AI binding named `AI` and declares the existing public Firebase Web API key. Keep `GROQ_API_KEY` and `GEMINI_API_KEY` as encrypted Cloudflare Worker secrets; never add them to GitHub.

The deployment workflow uses the repository's existing `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` GitHub Actions secrets. Wrangler deployment does not replace encrypted Worker secrets.

## Deployment note

The `deploy-ai-support-worker.yml` workflow deploys the existing `gemeni-api-key` Worker from this directory's Wrangler configuration. It preserves encrypted provider secrets already stored on the Worker. The Worker AI binding remains named `AI`.
