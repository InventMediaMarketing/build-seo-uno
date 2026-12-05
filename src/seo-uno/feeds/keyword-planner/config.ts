/**
 * seo.uno feed: Keyword Planner (Google Ads API), configuration and the
 * "connected" gate.
 *
 * Scope is deliberately small: only KeywordPlanIdeaService.GenerateKeywordIdeas
 * and KeywordPlanIdeaService.GenerateKeywordHistoricalMetrics. No rank, SERP,
 * backlink, forecast or campaign-mutate methods, ever.
 *
 * LIMITS (official docs, v26, read Dec 4 2026; official docs below):
 *  - Rate: both methods are limited to 1 request per second per customer ID
 *    (counted as 60 requests per 60 seconds). Over the limit the API answers
 *    RESOURCE_EXHAUSTED. The client serializes calls per customer ID with a
 *    1 s spacing (client.ts), which is best effort inside one Worker isolate;
 *    a RESOURCE_EXHAUSTED reply is surfaced as a typed "rate_limited" error.
 *  - Daily: Basic access allows 15,000 operations per day (sliding 24 hours,
 *    per Google Cloud project). Explorer allows 2,880 on production accounts
 *    but BLOCKS KeywordPlanIdeaService, so Explorer/Test access cannot run
 *    this feed against production account 916-024-2749. Paginated follow-up
 *    requests with a valid next_page_token are documented as not counting
 *    against the daily quota.
 *  - Cache: results are cached for 30 days (KEYWORD_PLANNER_CACHE_TTL_MS).
 *    A cached row keeps the pulled_at of the original pull.
 *
 * VOLUMES: avg_monthly_searches is an approximate 12-month average. The API
 * may also return nothing for a keyword. The feed passes through exactly what
 * the API returned, labels it approximate, and uses null (never 0, never an
 * estimate) when the API omitted a value.
 *
 * DEVELOPER TOKEN: Google sunset developer tokens on Sep 9 2026 (developer-token
 * page, last updated Dec 2 2026): access levels now belong to the Google Cloud
 * project that owns the OAuth client, and a `developer-token` header is
 * optional and ignored by the servers. So the feed does NOT require one. If
 * GOOGLE_ADS_DEVELOPER_TOKEN happens to be set it is still sent, in case a
 * future doc revision requires it again. [VERIFY] The REST auth page's summary
 * still says the header is required, while the sunset page says optional.
 */
export const KEYWORD_PLANNER_FEED_ID = "keyword-planner";
export const KEYWORD_PLANNER_FEED_NAME = "Keyword Planner (Google Ads API)";
export const KEYWORD_PLANNER_PROVIDER = "Google Ads API (Keyword Planner)";

export const GOOGLE_ADS_API_VERSION = "v26";
export const GOOGLE_ADS_BASE_URL = `https://googleads.googleapis.com/${GOOGLE_ADS_API_VERSION}`;
export const GOOGLE_OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";

/** Invent Media Ads account 916-024-2749 (invent.media.gg@gmail.com). Not a secret. */
export const KEYWORD_PLANNER_DEFAULT_CUSTOMER_ID = "9160242749";

/** 1 request per second per customer ID for both methods. */
export const KEYWORD_PLANNER_MIN_INTERVAL_MS = 1_000;
/** Basic access: 15,000 operations per day. */
export const KEYWORD_PLANNER_BASIC_DAILY_OPS = 15_000;
/** Keyword cache TTL: 30 days. */
export const KEYWORD_PLANNER_CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1_000;

/** generateKeywordIdeas: 1 to 20 seed keywords; up to 10,000 results per page. */
export const KEYWORD_PLANNER_MAX_SEED_KEYWORDS = 20;
export const KEYWORD_PLANNER_MAX_PAGE_SIZE = 10_000;
export const KEYWORD_PLANNER_DEFAULT_PAGE_SIZE = 100;
/** Cap on pages followed in one call (each page is one request, 1 s apart). */
export const KEYWORD_PLANNER_MAX_PAGES = 5;
/** generateKeywordHistoricalMetrics: up to 10,000 keywords per request. */
export const KEYWORD_PLANNER_MAX_METRICS_KEYWORDS = 10_000;

export const KEYWORD_PLANNER_VOLUME_NOTE =
  "avg_monthly_searches is Google's approximate 12-month average, shown exactly as the API returned it. null means the API returned no value.";

export const NOT_CONNECTED_WAITING_FOR_BASIC =
  "waiting for Google Ads API Basic access";
export const NOT_CONNECTED_OAUTH =
  "OAuth not configured: GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not set";
export const NOT_CONNECTED_REFRESH_TOKEN =
  "OAuth not configured: GOOGLE_ADS_REFRESH_TOKEN is not set";
export const NOT_CONNECTED_FLAG =
  "Keyword Planner live calls are switched off (KEYWORD_PLANNER_LIVE_ENABLED is not set)";

const ON_VALUES = ["1", "true", "yes", "on"];
export function isFlagOn(value: string | undefined | null): boolean {
  return Boolean(value && ON_VALUES.includes(value.trim().toLowerCase()));
}

/** Strips hyphens and spaces: "916-024-2749" -> "9160242749". Null if not 10 digits. */
export function normalizeCustomerId(
  value: string | undefined | null,
): string | null {
  const digits = (value ?? "").replace(/[\s-]/g, "");
  return /^\d{10}$/.test(digits) ? digits : null;
}

export type KeywordPlannerEnv = {
  /** Explicit flag: KEYWORD_PLANNER_LIVE_ENABLED. */
  liveEnabled: boolean;
  /** GOOGLE_ADS_BASIC_ACCESS_CONFIRMED: set only once Google granted Basic. */
  basicAccessConfirmed: boolean;
  clientId: string | null;
  clientSecret: string | null;
  refreshToken: string | null;
  customerId: string;
  /** Only for a manager (MCC) login. Not used today. */
  loginCustomerId: string | null;
  /** Optional and ignored by Google since Sep 9 2026. Sent only if set. */
  developerToken: string | null;
};

export type KeywordPlannerStatus = {
  feed: typeof KEYWORD_PLANNER_FEED_ID;
  name: typeof KEYWORD_PLANNER_FEED_NAME;
  provider: typeof KEYWORD_PLANNER_PROVIDER;
  connected: boolean;
  reason: string | null;
  reason_code: string | null;
  reasons: { code: string; message: string }[];
  limits: {
    requests_per_second_per_customer: 1;
    basic_daily_operations: number;
    cache_ttl_days: 30;
  };
};

/**
 * The connected check. Live calls are allowed only when ALL of these hold:
 *  1. Basic access is confirmed (GOOGLE_ADS_BASIC_ACCESS_CONFIRMED),
 *  2. the OAuth client (GOOGLE_CLIENT_ID/SECRET) and GOOGLE_ADS_REFRESH_TOKEN exist,
 *  3. the explicit flag KEYWORD_PLANNER_LIVE_ENABLED is on.
 * Otherwise the feed is "not connected" and no network call is made.
 */
export function evaluateKeywordPlannerStatus(
  env: KeywordPlannerEnv,
): KeywordPlannerStatus {
  const reasons: { code: string; message: string }[] = [];
  if (!env.basicAccessConfirmed) {
    reasons.push({
      code: "waiting_for_basic_access",
      message: NOT_CONNECTED_WAITING_FOR_BASIC,
    });
  }
  if (!env.clientId || !env.clientSecret) {
    reasons.push({
      code: "oauth_not_configured",
      message: NOT_CONNECTED_OAUTH,
    });
  }
  if (!env.refreshToken) {
    reasons.push({
      code: "refresh_token_missing",
      message: NOT_CONNECTED_REFRESH_TOKEN,
    });
  }
  if (!env.liveEnabled) {
    reasons.push({ code: "feed_disabled", message: NOT_CONNECTED_FLAG });
  }
  return {
    feed: KEYWORD_PLANNER_FEED_ID,
    name: KEYWORD_PLANNER_FEED_NAME,
    provider: KEYWORD_PLANNER_PROVIDER,
    connected: reasons.length === 0,
    reason: reasons[0]?.message ?? null,
    reason_code: reasons[0]?.code ?? null,
    reasons,
    limits: {
      requests_per_second_per_customer: 1,
      basic_daily_operations: KEYWORD_PLANNER_BASIC_DAILY_OPS,
      cache_ttl_days: 30,
    },
  };
}

type EnvReader = (name: string) => Promise<string | undefined>;

/** Reads the feed's env. Names only; values are never logged or returned. */
export async function readKeywordPlannerEnv(
  read: EnvReader,
): Promise<KeywordPlannerEnv> {
  const text = async (name: string) => (await read(name))?.trim() || null;
  return {
    liveEnabled: isFlagOn(await read("KEYWORD_PLANNER_LIVE_ENABLED")),
    basicAccessConfirmed: isFlagOn(
      await read("GOOGLE_ADS_BASIC_ACCESS_CONFIRMED"),
    ),
    clientId: await text("GOOGLE_CLIENT_ID"),
    clientSecret: await text("GOOGLE_CLIENT_SECRET"),
    refreshToken: await text("GOOGLE_ADS_REFRESH_TOKEN"),
    customerId:
      normalizeCustomerId(await read("GOOGLE_ADS_CUSTOMER_ID")) ??
      KEYWORD_PLANNER_DEFAULT_CUSTOMER_ID,
    loginCustomerId: normalizeCustomerId(
      await read("GOOGLE_ADS_LOGIN_CUSTOMER_ID"),
    ),
    developerToken: await text("GOOGLE_ADS_DEVELOPER_TOKEN"),
  };
}
