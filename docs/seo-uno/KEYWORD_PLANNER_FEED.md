# Keyword Planner (Google Ads API) feed

Free, first-party keyword ideas and approximate monthly search volume from the
Google Ads API Keyword Planner, in the seo.uno hub. Scope is two methods only:

- `POST https://googleads.googleapis.com/v26/customers/{id}:generateKeywordIdeas`
- `POST https://googleads.googleapis.com/v26/customers/{id}:generateKeywordHistoricalMetrics`

No rank, SERP, backlink, forecast or campaign-mutate calls. HTTPS `fetch` only
(no gRPC). DataForSEO stays off. Code: `src/seo-uno/feeds/keyword-planner/`.

## Status: not connected until Basic access

The feed makes **no Google call** unless all of these hold:

| Gate                                                                | Name                                         | Kind                                                 |
| ------------------------------------------------------------------- | -------------------------------------------- | ---------------------------------------------------- |
| Basic access granted by Google                                      | `GOOGLE_ADS_BASIC_ACCESS_CONFIRMED` = `true` | plain var (set by a human/bot after Google approves) |
| Explicit switch                                                     | `KEYWORD_PLANNER_LIVE_ENABLED` = `true`      | plain var                                            |
| OAuth client (same one as Search Console / Analytics)               | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`   | Worker secrets (already planned)                     |
| Ads refresh token (scope `https://www.googleapis.com/auth/adwords`) | `GOOGLE_ADS_REFRESH_TOKEN`                   | Worker secret                                        |

Otherwise the dashboard view, `/api/v1/feeds/...` and the MCP tools return a
not-connected state with a reason and no rows. Primary reason order:
`waiting for Google Ads API Basic access`, `OAuth not configured: ...`,
`OAuth not configured: GOOGLE_ADS_REFRESH_TOKEN is not set`, `Keyword Planner
live calls are switched off (KEYWORD_PLANNER_LIVE_ENABLED is not set)`. All
current blockers are listed in `reasons`.

Optional: `GOOGLE_ADS_CUSTOMER_ID` (defaults to the Invent Media account
**916-024-2749**, which is not a secret and lives in `config.ts`),
`GOOGLE_ADS_LOGIN_CUSTOMER_ID` (only for a manager account), and
`GOOGLE_ADS_DEVELOPER_TOKEN` (see below; never required).

## Developer token

Per Google's developer-token page (last updated Dec 2 2026), developer tokens
were sunset Sep 9 2026. Access levels now belong to the Google Cloud project
that owns the OAuth client, and a `developer-token` header is optional and
ignored by the servers. The feed does not require one. If
`GOOGLE_ADS_DEVELOPER_TOKEN` is set it is still sent, in case a doc revision
requires it again. [VERIFY] The REST auth page still says a token is required in
its summary, which disagrees with the sunset page; do not collect or apply for a
token for this new signup.

## Limits (official docs, v26, read Dec 4 2026)

- **1 request per second per customer ID** for both methods (60 requests per 60
  seconds). Over the limit the API returns `RESOURCE_EXHAUSTED`. The client spaces
  calls per customer by 1 s (best effort inside one Worker isolate) and maps
  `RESOURCE_EXHAUSTED` to a `rate_limited` error (REST 429 + `Retry-After: 1`).
- **15,000 operations per day at Basic** (sliding 24 hours, per Cloud project).
  Explorer (2,880/day) blocks `KeywordPlanIdeaService`, and Test access cannot reach
  production accounts, so only Basic works against 916-024-2749. Paginated
  follow-ups with a valid `next_page_token` do not count toward the daily quota.
- **30-day cache** (`KEYWORD_PLANNER_CACHE_TTL_MS`) in the object store (R2, or the
  KV fallback). A cached response keeps its original `pulled_at` and is marked
  `cached: true`.
- Ideas: 1 to 20 seed keywords, a URL, or a site; up to 10 geo constants; up to
  10,000 results per page; the client follows `next_page_token` up to 5 pages per call.
  Historical metrics: up to 10,000 keywords per request (larger lists are split).

## Volumes are approximate and never invented

`avg_monthly_searches` is Google's approximate 12-month average, shown exactly as
returned (`volume_label: "approximate"`). If Google omits a value the field is
`null` and the UI shows a dash. The feed never fills in, rounds or estimates a
number, and does not turn buckets or missing metrics into exact counts.

## Surfaces

Dashboard: project menu, **Keyword Planner** (`/p/{projectId}/keyword-planner`).

REST (same auth as the dashboard; always JSON; each row carries `source`,
`provider`, `pulled_at`; not-connected is HTTP 200 with `connected:false`):

| Method | Path                                                                                                                      |
| ------ | ------------------------------------------------------------------------------------------------------------------------- | ---- | ----------------------------------------------------------------------------------- |
| GET    | `/api/v1/feeds`                                                                                                           |
| GET    | `/api/v1/feeds/keyword-planner` (status)                                                                                  |
| POST   | `/api/v1/feeds/keyword-planner/ideas` body `{keywords?                                                                    | url? | site?, language?, geoTargetConstants?, network?, pageSize?, pageToken?, maxPages?}` |
| POST   | `/api/v1/feeds/keyword-planner/metrics` body `{keywords[], language?, geoTargetConstants?, network?, includeAverageCpc?}` |

MCP tools: `keyword_planner_status`, `keyword_planner_ideas`,
`keyword_planner_metrics`.

## Tests

`src/seo-uno/feeds/keyword-planner/*.test.ts` and
`src/server/mcp/tools/keyword-planner-tools.test.ts` use mocked v26 JSON and a fake
`fetch`; the global `fetch` is replaced so a stray live call fails the test. CI makes
no Google Ads or Google OAuth call.
