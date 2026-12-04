# seo.uno fork: base deploy notes

Fork of every-app/open-seo (MIT, v0.1.33) as `InventMediaMarketing/build-seo-uno`.
Fork-specific code lives in `src/seo-uno/` and `deploy/seo-uno/`; upstream files
carry only small, commented `seo.uno fork:` edits (see the handoff's upstream
list).

## Fork changes

1. **DataForSEO / treg optional at deploy.** `scripts/selfhost-deploy-preflight.mjs`
   and `deploy/alchemy/alchemy.run.ts` no longer stop a self-host deploy when
   neither `DATAFORSEO_API_KEY` nor `TREG_API_TOKEN` is set (hosted-prod still
   requires `DATAFORSEO_API_KEY`). With no key, a DataForSEO call fails before
   any request leaves, with `DATAFORSEO_AUTH_FAILED` and the message
   "not connected: no DataForSEO key". The app banner and setup modal show the
   same text. No data is invented.
2. **Telemetry off by default.** The OpenSEO self-host heartbeat (PostHog) is
   sent only if `SEO_UNO_TELEMETRY_ENABLED` is `1`/`true`/`yes`/`on`. Unset =
   off. Browser PostHog and server PostHog error capture already ran only in
   hosted mode. There is no Sentry.
3. **R2 optional.** When no R2 bucket is bound, object storage (DataForSEO
   response cache, site-audit Lighthouse payloads, AI visibility exports) uses
   the KV namespace under `seo-uno-obj/` (`src/seo-uno/object-store.ts`).
   Alchemy: `SEO_UNO_OBJECT_STORE=kv` skips creating and binding R2. KV limits:
   25 MiB per value, 1,000 keys per list page, 1 KiB metadata.

## Deploy with wrangler (not Alchemy)

Alchemy stores its state in a Cloudflare state-store Worker that reads the
account Secrets Store; this account's API token gets
`Authentication error` [code 10000] on the Secrets Store API, so the deploy
uses wrangler with `deploy/seo-uno/wrangler.*.jsonc`.

```bash
pnpm build:report-widgets && pnpm vite build --mode selfhost
pnpm exec wrangler deploy -c deploy/seo-uno/wrangler.audit.jsonc   # aux worker first
pnpm exec wrangler deploy -c deploy/seo-uno/wrangler.app.jsonc
```

Set `WRANGLER_SEND_METRICS=false` to keep the wrangler CLI from sending metrics.
