# seo.uno DataForSEO wiring (prep)

Giaco is signing up at DataForSEO as giacomo@invent.media. A $50 deposit is
approved. The login and API password will arrive later via Roman's secret
cards (`DATAFORSEO_LOGIN`, `DATAFORSEO_PASSWORD`). This document is the prep:
no live DataForSEO call, no secret is set, and nothing is deployed from here.

## Secret names the fork actually reads

| Name                 | Role                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DATAFORSEO_API_KEY` | The only credential the adapter uses. **Base64 of `login:password`** (DataForSEO email + API password), sent as `Authorization: Basic <key>`. See `docs/DATAFORSEO_API_KEY.md` and `src/shared/selfhost-checks.ts` (`looksLikeDataForSeoKey`). This is not the "API key" string shown besides the Base64 field on DataForSEO's API Access page. |
| `TREG_API_TOKEN`     | Alternative. Unused here. If both are set, `DATAFORSEO_API_KEY` wins.                                                                                                                                                                                                                                                                           |

There is **no sandbox/live flag**. Live traffic is hardcoded to
`https://api.dataforseo.com`. The sandbox host
(`https://sandbox.dataforseo.com`) is used only for free SERP-location
validation when saving a rank tracker.

Related switches (not secrets):

- `DATAFORSEO_DAILY_CAP_USD` — seo.uno daily spend cap, default `"2"`. Set to
  `off`, `0`, or `unlimited` to disable. Written in
  `deploy/seo-uno/wrangler.app.jsonc` and `wrangler.audit.jsonc`.

## One-command run (after the cards arrive)

Write the two values to a mode-600 file, then:

```bash
# check only (no Cloudflare writes):
deploy/seo-uno/set-dataforseo-secret.sh --dry-run --credentials /workspace/seo-uno/.secrets/dataforseo.env

# set the secret (this *does* deploy a new Worker version — see below):
deploy/seo-uno/set-dataforseo-secret.sh --credentials /workspace/seo-uno/.secrets/dataforseo.env
```

The script loads `/workspace/seo-uno/.secrets/seo-uno-henry.env` in a subshell,
exports `CLOUDFLARE_API_TOKEN=$SEO_UNO_HENRY`, builds
`base64(login:password)` on the box, and pipes it to
`wrangler secret put DATAFORSEO_API_KEY` on **build-seo-uno** and
**build-seo-uno-audit**. It never prints the values. The audit Worker needs
the key because Site Audit Lighthouse runs there.

### Does `wrangler secret put` redeploy? Does it affect workers.dev?

Yes, it redeploys. Cloudflare's Secrets docs and `wrangler secret put --help`
(via the Workers commands page): _"`wrangler secret put` creates a new version
of the Worker and deploys it immediately."_ (`wrangler versions secret put`
would only upload a version, and is not what this script uses.)

Both wrangler configs have `"workers_dev": false` and `"preview_urls": false`,
so that deploy should keep the `*.workers.dev` subdomain off. The script still
re-checks both Workers afterwards and turns the subdomain off again if it is
on. app.seo.uno behind Access stays the only way in.

## Spend guard

Upstream OpenSEO meters DataForSEO **only in hosted mode** (Autumn credits, in
`meterDataforseoCalls`). On seo.uno (`AUTH_MODE=cloudflare_access`) that
function runs the provider call with no cap. There is a concurrency cap of 4
in-flight calls (`request-slots.ts`), which is not a spend cap.

seo.uno therefore has a default-on daily cap:

- Var: `DATAFORSEO_DAILY_CAP_USD` (default **$2** per UTC day).
- Enforced in `src/seo-uno/dataforseo-daily-cap.ts`, hooked from
  `src/server/lib/dataforseo/core.ts` before every live call (sandbox skipped).
- Ledger in D1 (`dataforseo_daily_spend` / `dataforseo_daily_reservations`):
  reserve then settle the actual envelope cost, or roll back a failed call.
  Missing or unreadable store fails closed (`DATAFORSEO_DAILY_CAP_UNAVAILABLE`).
  A missing day on a readable store is $0.
- Over the cap, the UI shows **“daily cap reached: DataForSEO calls are paused
  until the next UTC day…”** (`DATAFORSEO_DAILY_CAP` in
  `src/client/lib/error-messages.ts`).
- Spend is whatever the API reports on the envelope (`cost`); missing costs are
  recorded as 0, never invented. Lighthouse (body not read in the transport)
  reserves a conservative $0.005 estimate from OpenSEO's pricing table, then
  settles that estimate on success.

**Provider-side limit (verified):** DataForSEO lets the account owner set a
daily expenses limit in the dashboard under Settings (all APIs, or one API /
endpoint). Over the limit, new tasks return error **40203** until the next UTC
day. Official pages: [Can I set a limit for my payments?](https://dataforseo.com/help-center/limit-my-payments)
and [Dashboard guide](https://dataforseo.com/help-center/dfs-dashboard-how-to-find-everything)
(updated 18 Nov 2026). Giaco should set a dashboard limit as a second guard
when the account exists. Auto-Recharge should stay **off**.

## Views and features that light up

These use DataForSEO. Rough per-call costs are from OpenSEO's
`src/server/lib/dataforseo/pricing.ts`, which cites DataForSEO's public pricing
pages and measured bills (table read Sep 2026; some figures labelled
"measured"). They are approximate upper bounds, not a quote.

| View / feature     | Route                           | What it calls                                                         | Rough cost (from those docs)                                                                                                                                                                                                                          |
| ------------------ | ------------------------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyword Research   | `/p/:id/keywords`               | Labs related / suggestions / ideas; optional Google Ads live volume   | Labs: **$0.012 / task + $0.00012 / row** (doubled with clickstream). Google Ads live: **$0.09 / task** (also `LOCAL_VOLUME_COST_USD`).                                                                                                                |
| Domain Overview    | `/p/:id/domain`                 | Labs rank overview, ranked keywords, relevant pages, SERP competitors | Same Labs rates. Rank overview is one row (~$0.012).                                                                                                                                                                                                  |
| Backlinks          | `/p/:id/backlinks`              | Backlinks summary, rows, referring domains, domain pages, history     | **$0.024 / task + $0.000036 / row**.                                                                                                                                                                                                                  |
| Rank Tracking      | `/p/:id/rank-tracking`          | Queued Google Organic SERP                                            | **~$0.0012** for the first page of 10 (includes `resolve_poisoned_results`), **+$0.00045** per extra page of 10. Keywords with search operators (e.g. `site:`) cost **5×**.                                                                           |
| Local SEO          | `/p/:id/local-seo`              | Google Maps / Local Finder SERP                                       | Maps live **~$0.002 / request** through depth 100; queued Maps task **~$0.0012**. Local Finder bills per page of 10 at a higher rate (measured $0.02 at depth 100). Business listings **$0.012 + $0.00036 / row**; My Business info live **$0.0054**. |
| Site Audit         | `/p/:id/audit`                  | OnPage Lighthouse live (the HTML crawl is OpenSEO's own)              | Lighthouse live **~$0.005** (list price; fixtures $0.00425). Runs on the audit Worker.                                                                                                                                                                |
| Dashboard          | `/p/:id`                        | Domain / rank snippets via the same Labs client                       | Labs rates above.                                                                                                                                                                                                                                     |
| Prompt Tracking    | `/p/:id/ai-visibility`          | AI Optimization tracking + SERP                                       | Tracking task **$0.0012 / record**; live answer **$0.004**.                                                                                                                                                                                           |
| Prompt Research    | `/p/:id/ai-visibility/research` | LLM mentions search / aggregates                                      | **$0.10 / request + $0.001 / row** (~$0.101 when one row is returned).                                                                                                                                                                                |
| Prompt Explorer    | `/p/:id/prompt-explorer`        | LLM response (token-priced, measured + padded)                        | Roughly **$0.04–$0.18** per response depending on the model and whether web search is on (see `llmResponseUsd`).                                                                                                                                      |
| MCP research tools | `/mcp`                          | Same DataForSEO methods as the views                                  | Same rates.                                                                                                                                                                                                                                           |

**Does not use DataForSEO:** Keywords Everywhere, Keyword Planner (Google Ads
API), GSC Insights, Google Analytics, IndexNow, the content workspace, and
sign-in. Those keep working if the key is missing (they have their own
not-connected states).

Until the secret is set, DataForSEO-backed views already show
`not connected: no DataForSEO key`.
