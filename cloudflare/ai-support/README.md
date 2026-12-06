# AI Support Worker security

Worker: `gemeni-api-key`

- IP quota: 10 requests / 60 seconds.
- Authenticated Firebase UID quota: 20 requests / 60 seconds.
- Request body maximum: 16 KiB.
- Missing or unavailable rate-limit bindings fail closed with HTTP 503; exhausted quotas return HTTP 429.

Keep `GROQ_API_KEY` and `GEMINI_API_KEY` as encrypted Worker secrets. The existing Workers AI binding is named `AI`.
