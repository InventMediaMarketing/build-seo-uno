/* eslint-disable max-lines */
/**
 * Keyword Planner (Google Ads API v26) REST client. HTTPS `fetch` only, no
 * gRPC, no client library. Two methods and nothing else:
 *   POST {base}/customers/{id}:generateKeywordIdeas
 *   POST {base}/customers/{id}:generateKeywordHistoricalMetrics
 *
 * This module never decides whether a live call is allowed. The caller
 * (service.ts) checks evaluateKeywordPlannerStatus() first. Tests pass a fake
 * fetch; CI makes no live Google Ads call. See config.ts for limits.
 */
import {
  GOOGLE_ADS_BASE_URL,
  GOOGLE_OAUTH_TOKEN_URL,
  KEYWORD_PLANNER_DEFAULT_PAGE_SIZE,
  KEYWORD_PLANNER_MAX_METRICS_KEYWORDS,
  KEYWORD_PLANNER_MAX_PAGES,
  KEYWORD_PLANNER_MAX_PAGE_SIZE,
  KEYWORD_PLANNER_MAX_SEED_KEYWORDS,
  KEYWORD_PLANNER_MIN_INTERVAL_MS,
  KEYWORD_PLANNER_PROVIDER,
  type KeywordPlannerEnv,
} from "./config";
import { GOOGLE_ADS_SCOPE } from "@/shared/google-ads";
import type { FeedRowBase } from "../types";

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>;

export type KeywordPlannerDeps = {
  fetchImpl?: FetchLike;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
};

export const IDEAS_SOURCE = `Google Ads API v26 KeywordPlanIdeaService.GenerateKeywordIdeas`;
export const METRICS_SOURCE = `Google Ads API v26 KeywordPlanIdeaService.GenerateKeywordHistoricalMetrics`;

export type MonthlySearchVolume = {
  year: number | null;
  /** Google's month enum as returned, e.g. "JANUARY". */
  month: string | null;
  monthly_searches: number | null;
};

export type KeywordPlannerRow = FeedRowBase & {
  keyword: string;
  close_variants: string[];
  /** Approximate 12-month average as returned by Google; null when absent. */
  avg_monthly_searches: number | null;
  volume_label: "approximate";
  monthly_search_volumes: MonthlySearchVolume[];
  /** LOW | MEDIUM | HIGH | UNSPECIFIED | UNKNOWN as returned, else null. */
  competition: string | null;
  /** 0..100 as returned, else null. */
  competition_index: number | null;
  low_top_of_page_bid_micros: number | null;
  high_top_of_page_bid_micros: number | null;
  average_cpc_micros: number | null;
};

export type KeywordTargeting = {
  /** e.g. "languageConstants/1000" (English). */
  language?: string;
  /** Up to 10, e.g. "geoTargetConstants/2840" (United States). */
  geoTargetConstants?: string[];
  network?: "GOOGLE_SEARCH" | "GOOGLE_SEARCH_AND_PARTNERS";
};

export type IdeasSeed =
  | { keywords: string[] }
  | { url: string }
  | { keywords: string[]; url: string }
  | { site: string };

export type KeywordPlannerErrorCode =
  | "rate_limited"
  | "access_denied"
  | "unauthenticated"
  | "invalid_request"
  | "upstream_error"
  | "token_refresh_failed";

export class KeywordPlannerApiError extends Error {
  readonly code: KeywordPlannerErrorCode;
  readonly httpStatus: number;
  readonly googleStatus: string | null;
  readonly requestId: string | null;
  constructor(input: {
    code: KeywordPlannerErrorCode;
    httpStatus: number;
    googleStatus?: string | null;
    requestId?: string | null;
    message: string;
  }) {
    super(input.message);
    this.name = "KeywordPlannerApiError";
    this.code = input.code;
    this.httpStatus = input.httpStatus;
    this.googleStatus = input.googleStatus ?? null;
    this.requestId = input.requestId ?? null;
  }
}

// ---------------------------------------------------------------- rate limit
// 1 request per second per customer ID. Serializes calls for one customer in
// this isolate and spaces their start times by KEYWORD_PLANNER_MIN_INTERVAL_MS.
const nextSlotByCustomer = new Map<string, number>();

export function resetRateLimiterForTests() {
  nextSlotByCustomer.clear();
  cachedToken = null;
}

async function waitForSlot(customerId: string, deps: KeywordPlannerDeps) {
  const now = deps.now ?? (() => new Date());
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));
  const t = now().getTime();
  const slot = Math.max(t, nextSlotByCustomer.get(customerId) ?? 0);
  // Reserve the slot before sleeping so concurrent callers queue behind it.
  nextSlotByCustomer.set(customerId, slot + KEYWORD_PLANNER_MIN_INTERVAL_MS);
  if (slot > t) await sleep(slot - t);
}

// --------------------------------------------------------------------- auth
let cachedToken: { key: string; token: string; expiresAt: number } | null =
  null;

async function getAccessToken(
  env: KeywordPlannerEnv,
  deps: KeywordPlannerDeps,
): Promise<string> {
  const doFetch = deps.fetchImpl ?? fetch;
  const now = (deps.now ?? (() => new Date()))().getTime();
  const key = `${env.clientId}:${env.refreshToken?.length}`;
  if (cachedToken && cachedToken.key === key && cachedToken.expiresAt > now) {
    return cachedToken.token;
  }
  const res = await doFetch(GOOGLE_OAUTH_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: env.clientId ?? "",
      client_secret: env.clientSecret ?? "",
      refresh_token: env.refreshToken ?? "",
    }).toString(),
  });
  if (!res.ok) {
    // Never echo the response body: it can name the client or the grant.
    throw new KeywordPlannerApiError({
      code: "token_refresh_failed",
      httpStatus: res.status,
      message: `Google OAuth token refresh failed (HTTP ${res.status}). Re-check the OAuth client and GOOGLE_ADS_REFRESH_TOKEN (scope ${GOOGLE_ADS_SCOPE}).`,
    });
  }
  const body: unknown = await res.json();
  const token = isRecord(body) ? body.access_token : null;
  const expiresIn = isRecord(body) ? toNumber(body.expires_in) : null;
  if (typeof token !== "string" || token === "") {
    throw new KeywordPlannerApiError({
      code: "token_refresh_failed",
      httpStatus: res.status,
      message: "Google OAuth token refresh returned no access token.",
    });
  }
  cachedToken = {
    key,
    token,
    expiresAt: now + Math.max(0, (expiresIn ?? 3600) - 60) * 1_000,
  };
  return token;
}

// ------------------------------------------------------------------ helpers
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** int64 arrives as a JSON string in the REST API. Null when absent or not finite. */
export function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function toText(value: unknown): string | null {
  return typeof value === "string" && value !== "" ? value : null;
}

function parseMetrics(metrics: unknown) {
  const m = isRecord(metrics) ? metrics : {};
  const volumes = Array.isArray(m.monthlySearchVolumes)
    ? m.monthlySearchVolumes.filter(isRecord).map(
        (v): MonthlySearchVolume => ({
          year: toNumber(v.year),
          month: toText(v.month),
          monthly_searches: toNumber(v.monthlySearches),
        }),
      )
    : [];
  return {
    avg_monthly_searches: toNumber(m.avgMonthlySearches),
    monthly_search_volumes: volumes,
    competition: toText(m.competition),
    competition_index: toNumber(m.competitionIndex),
    low_top_of_page_bid_micros: toNumber(m.lowTopOfPageBidMicros),
    high_top_of_page_bid_micros: toNumber(m.highTopOfPageBidMicros),
    average_cpc_micros: toNumber(m.averageCpcMicros),
  };
}

export function parseIdeaResults(
  results: unknown,
  meta: { pulledAt: string },
): KeywordPlannerRow[] {
  if (!Array.isArray(results)) return [];
  const rows: KeywordPlannerRow[] = [];
  for (const item of results) {
    if (!isRecord(item) || typeof item.text !== "string") continue;
    rows.push({
      keyword: item.text,
      close_variants: stringArray(item.closeVariants),
      ...parseMetrics(item.keywordIdeaMetrics),
      volume_label: "approximate",
      source: IDEAS_SOURCE,
      provider: KEYWORD_PLANNER_PROVIDER,
      pulled_at: meta.pulledAt,
    });
  }
  return rows;
}

export function parseMetricsResults(
  results: unknown,
  meta: { pulledAt: string },
): KeywordPlannerRow[] {
  if (!Array.isArray(results)) return [];
  const rows: KeywordPlannerRow[] = [];
  for (const item of results) {
    if (!isRecord(item) || typeof item.text !== "string") continue;
    rows.push({
      keyword: item.text,
      close_variants: stringArray(item.closeVariants),
      ...parseMetrics(item.keywordMetrics),
      volume_label: "approximate",
      source: METRICS_SOURCE,
      provider: KEYWORD_PLANNER_PROVIDER,
      pulled_at: meta.pulledAt,
    });
  }
  return rows;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];
}

function mapError(res: Response, body: unknown): KeywordPlannerApiError {
  const err = isRecord(body) && isRecord(body.error) ? body.error : {};
  const googleStatus = toText(err.status);
  const message = toText(err.message) ?? `HTTP ${res.status}`;
  const requestId = res.headers.get("request-id");
  let code: KeywordPlannerErrorCode = "upstream_error";
  let text = `Google Ads API error (HTTP ${res.status}${googleStatus ? ` ${googleStatus}` : ""}): ${message}`;
  if (res.status === 429 || googleStatus === "RESOURCE_EXHAUSTED") {
    code = "rate_limited";
    text = `Google Ads API rate limit (RESOURCE_EXHAUSTED): Keyword Planner allows 1 request per second per customer ID and 15,000 operations per day at Basic. ${message}`;
  } else if (res.status === 401 || googleStatus === "UNAUTHENTICATED") {
    code = "unauthenticated";
  } else if (res.status === 403 || googleStatus === "PERMISSION_DENIED") {
    code = "access_denied";
    text = `Google Ads API denied the request (HTTP ${res.status} ${googleStatus ?? ""}). The Cloud project may not have Basic access yet (Explorer cannot call KeywordPlanIdeaService). ${message}`;
  } else if (res.status === 400 || googleStatus === "INVALID_ARGUMENT") {
    code = "invalid_request";
  }
  return new KeywordPlannerApiError({
    code,
    httpStatus: res.status,
    googleStatus,
    requestId,
    message: text,
  });
}

async function post(
  method: "generateKeywordIdeas" | "generateKeywordHistoricalMetrics",
  env: KeywordPlannerEnv,
  body: Record<string, unknown>,
  deps: KeywordPlannerDeps,
): Promise<Record<string, unknown>> {
  const doFetch = deps.fetchImpl ?? fetch;
  const accessToken = await getAccessToken(env, deps);
  await waitForSlot(env.customerId, deps);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  // Optional and ignored by Google since Sep 9 2026. Sent only if provided.
  if (env.developerToken) headers["developer-token"] = env.developerToken;
  if (env.loginCustomerId) headers["login-customer-id"] = env.loginCustomerId;
  const res = await doFetch(
    `${GOOGLE_ADS_BASE_URL}/customers/${env.customerId}:${method}`,
    { method: "POST", headers, body: JSON.stringify(body) },
  );
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (!res.ok) throw mapError(res, payload);
  return isRecord(payload) ? payload : {};
}

function targetingBody(t: KeywordTargeting | undefined) {
  const body: Record<string, unknown> = {};
  if (t?.language) body.language = t.language;
  if (t?.geoTargetConstants?.length) {
    body.geoTargetConstants = t.geoTargetConstants.slice(0, 10);
  }
  if (t?.network) body.keywordPlanNetwork = t.network;
  return body;
}

export function cleanKeywords(input: readonly string[], max: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const kw = raw.trim().toLowerCase();
    if (!kw || seen.has(kw)) continue;
    seen.add(kw);
    out.push(kw);
    if (out.length >= max) break;
  }
  return out;
}

export function buildIdeasBody(
  seed: IdeasSeed,
  targeting: KeywordTargeting | undefined,
  pageSize: number,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    ...targetingBody(targeting),
    pageSize: Math.min(
      Math.max(1, Math.floor(pageSize)),
      KEYWORD_PLANNER_MAX_PAGE_SIZE,
    ),
  };
  if ("site" in seed) {
    body.siteSeed = { site: seed.site };
  } else if ("keywords" in seed && "url" in seed) {
    body.keywordAndUrlSeed = {
      url: seed.url,
      keywords: cleanKeywords(seed.keywords, KEYWORD_PLANNER_MAX_SEED_KEYWORDS),
    };
  } else if ("url" in seed) {
    body.urlSeed = { url: seed.url };
  } else {
    body.keywordSeed = {
      keywords: cleanKeywords(seed.keywords, KEYWORD_PLANNER_MAX_SEED_KEYWORDS),
    };
  }
  return body;
}

export type IdeasPage = {
  rows: KeywordPlannerRow[];
  next_page_token: string | null;
  total_size: number | null;
  pages_fetched: number;
  pulled_at: string;
};

/**
 * generateKeywordIdeas with pagination. Follows next_page_token up to
 * `maxPages` pages (default 1). All request fields stay identical across pages,
 * as the docs require; only pageToken changes. Returns the last
 * next_page_token so callers can continue.
 */
export async function generateKeywordIdeas(
  env: KeywordPlannerEnv,
  input: {
    seed: IdeasSeed;
    targeting?: KeywordTargeting;
    pageSize?: number;
    pageToken?: string | null;
    maxPages?: number;
  },
  deps: KeywordPlannerDeps = {},
): Promise<IdeasPage> {
  const baseBody = buildIdeasBody(
    input.seed,
    input.targeting,
    input.pageSize ?? KEYWORD_PLANNER_DEFAULT_PAGE_SIZE,
  );
  const maxPages = Math.min(
    Math.max(1, Math.floor(input.maxPages ?? 1)),
    KEYWORD_PLANNER_MAX_PAGES,
  );
  const now = deps.now ?? (() => new Date());
  const rows: KeywordPlannerRow[] = [];
  let token: string | null = input.pageToken ?? null;
  let totalSize: number | null = null;
  let pages = 0;
  const pulledAt = now().toISOString();
  do {
    const payload = await post(
      "generateKeywordIdeas",
      env,
      token ? { ...baseBody, pageToken: token } : baseBody,
      deps,
    );
    pages += 1;
    // Each page is stamped with the time it came back.
    rows.push(
      ...parseIdeaResults(payload.results, { pulledAt: now().toISOString() }),
    );
    totalSize = toNumber(payload.totalSize) ?? totalSize;
    token = toText(payload.nextPageToken);
  } while (token && pages < maxPages);
  return {
    rows,
    next_page_token: token,
    total_size: totalSize,
    pages_fetched: pages,
    pulled_at: pulledAt,
  };
}

/**
 * generateKeywordHistoricalMetrics. Up to 10,000 keywords per request; larger
 * lists are split into several requests (1 s apart). Google merges close
 * variants, so fewer rows than keywords can come back.
 */
export async function generateKeywordHistoricalMetrics(
  env: KeywordPlannerEnv,
  input: {
    keywords: readonly string[];
    targeting?: KeywordTargeting;
    includeAverageCpc?: boolean;
  },
  deps: KeywordPlannerDeps = {},
): Promise<{ rows: KeywordPlannerRow[]; requests: number; pulled_at: string }> {
  const keywords = cleanKeywords(input.keywords, Number.MAX_SAFE_INTEGER);
  const now = deps.now ?? (() => new Date());
  const pulledAt = now().toISOString();
  const rows: KeywordPlannerRow[] = [];
  let requests = 0;
  for (
    let i = 0;
    i < keywords.length;
    i += KEYWORD_PLANNER_MAX_METRICS_KEYWORDS
  ) {
    const chunk = keywords.slice(i, i + KEYWORD_PLANNER_MAX_METRICS_KEYWORDS);
    const payload = await post(
      "generateKeywordHistoricalMetrics",
      env,
      {
        ...targetingBody(input.targeting),
        keywords: chunk,
        ...(input.includeAverageCpc
          ? { historicalMetricsOptions: { includeAverageCpc: true } }
          : {}),
      },
      deps,
    );
    requests += 1;
    rows.push(...parseMetricsResults(payload.results, { pulledAt }));
  }
  return { rows, requests, pulled_at: pulledAt };
}
