/**
 * seo.uno Moz adapter.
 *
 * JSON-RPC POST https://api.moz.com/jsonrpc with the `x-moz-token` header.
 * Feature flag SEO_UNO_MOZ_ENABLED and MOZ_API_TOKEN must both be set
 * before any live call.
 * This module never sets a secret. No live Moz calls from tests or from
 * the default not-connected path.
 *
 * Config vars, read at runtime (bad or missing values fall back):
 *   MOZ_MONTHLY_ROW_CAP, default "45" (production sets 2500; stay at or below 2500)
 *   MOZ_MIN_INTERVAL_MS, default "10000"
 * Hub sections are button-pulled. Cache by UTC month (document the gap vs
 * Moz's period_reset at 3:00 AM ET on the 1st). Failed calls never cache
 * or increment the ledger. JSON-RPC id is a random UUID, never the cache key.
 */

import { isMozEnabled } from "@/seo-uno/flags";
import { MOZ_HISTORY_SERIES } from "@/seo-uno/moz-parse";

export const MOZ_PROVIDER = "Moz";
export const MOZ_SOURCE = "Moz API JSON-RPC https://api.moz.com/jsonrpc";
export const MOZ_ENDPOINT = "https://api.moz.com/jsonrpc";
export const MOZ_MONTHLY_ROW_CAP_DEFAULT = 45;
export const MOZ_MIN_INTERVAL_MS_DEFAULT = 10_000;

export const MOZ_METHOD_SITE_METRICS = "data.site.metrics.fetch";
export const MOZ_METHOD_DISTRIBUTIONS = "data.site.metrics.distributions.fetch";
export const MOZ_METHOD_HISTORIES = "data.site.metrics.histories.fetch";
export const MOZ_METHOD_BRAND_AUTHORITY =
  "data.site.metrics.brand.authority.fetch";
export const MOZ_METHOD_KEYWORD_METRICS = "data.keyword.metrics.fetch";
export const MOZ_METHOD_KEYWORD_SUGGEST = "data.keyword.suggestion.list";
export const MOZ_METHOD_KEYWORD_SERP = "data.keyword.serp.fetch";
export const MOZ_METHOD_LINKING_DOMAINS = "data.site.linking-domain.list";
export const MOZ_METHOD_LINKS = "data.site.link.list";
export const MOZ_METHOD_GAINED =
  "data.site.linking-domain.filter.recently-gained";
export const MOZ_METHOD_LOST = "data.site.linking-domain.filter.recently-lost";
export const MOZ_METHOD_ANCHORS = "data.site.anchor-text.list";
export const MOZ_METHOD_TOP_PAGES = "data.site.top-page.list";
export const MOZ_METHOD_RANKING_COUNT = "data.site.ranking-keyword.count";
export const MOZ_METHOD_RANKING_LIST = "data.site.ranking-keyword.list";
export const MOZ_METHOD_COMPETITORS = "data.site.competitor.fetch";
export const MOZ_METHOD_INTERSECT = "data.site.link.intersect.fetch";
export const MOZ_METHOD_ASYNC_LOOKUP = "async.call.lookup";
export const MOZ_METHOD_QUOTA = "quota.lookup";
export const MOZ_METHOD_INDEX = "metadata.index.fetch";

export const MOZ_LOCALE = "en-US";
/** Official competitor pre-authorization; actual charge is 2× returned. */
export const MOZ_COMPETITOR_RESERVE = 50;
/** Spec default for link-gap v1; N × this is the reserved cost. */
export const MOZ_INTERSECT_LIMIT = 10;
export const MOZ_COMPETITOR_DISPLAY_CAP = 10;
export const MOZ_ASYNC_POLL_MS = 5_000;
export const MOZ_ASYNC_TIMEOUT_MS = 120_000;
/** Official suggestion.list expected 30s, timeout 240s. */
export const MOZ_SUGGEST_TIMEOUT_MS = 240_000;
export const MOZ_METRICS_RESERVE = 5;
export const MOZ_SERP_RESERVE = 15;

/** Official list default. offset.limit must be between 1 and 50. */
export const MOZ_LIST_LIMIT = 25;

export const MOZ_QUOTA_PATH_DATA = "api.limits.data.rows";
export const MOZ_QUOTA_PATH_MOZSCAPE = "api.limits.mozscape.rows";

export const MOZ_ROW_COST = {
  siteMetrics: 1,
  distributions: 1,
  history: MOZ_HISTORY_SERIES.length,
  brandAuthority: 1,
  keywordMetrics: 4,
  kwMetrics: 5,
  kwSuggest: MOZ_LIST_LIMIT,
  kwSerp: 15,
  linkingDomains: MOZ_LIST_LIMIT,
  links: MOZ_LIST_LIMIT,
  gained: MOZ_LIST_LIMIT,
  lost: MOZ_LIST_LIMIT,
  anchors: MOZ_LIST_LIMIT,
  topPages: MOZ_LIST_LIMIT,
  rankingCount: 1,
  rankingList: MOZ_LIST_LIMIT,
  competitors: MOZ_COMPETITOR_RESERVE,
  intersect: MOZ_INTERSECT_LIMIT * 3,
  quota: 0,
  index: 0,
  asyncLookup: 0,
} as const;

export const MOZ_NOT_CONNECTED_FLAG_OFF =
  "flagged off: SEO_UNO_MOZ_ENABLED is not on, and MOZ_API_TOKEN is unset. No Moz calls are made. Roman will set the token from a secret card later.";

export type MozCacheSource = "app" | "box-pulled";

export type MozCacheEntry = {
  key: string;
  month: string; // YYYY-MM UTC
  pulledAt: string;
  rowsCharged: number;
  payload: unknown;
  source?: MozCacheSource;
};

export type MozCacheStore = {
  get(key: string): Promise<MozCacheEntry | null> | MozCacheEntry | null;
  set(entry: MozCacheEntry): Promise<void> | void;
  monthRowsUsed(month: string): Promise<number> | number;
};

export type MozThrottleState = {
  lastRequestAtMs: number | null;
};

export function utcMonth(now: Date): string {
  return now.toISOString().slice(0, 7);
}

export type MozCacheKind =
  | "site"
  | "distributions"
  | "history"
  | "brand"
  | "keyword"
  | "kw_metrics"
  | "kw_serp"
  | "kw_suggest"
  | "kw_suggest_job"
  | "links"
  | "linking_domains"
  | "gained"
  | "lost"
  | "anchors"
  | "top_pages"
  | "ranking_count"
  | "ranking_list"
  | "competitors"
  | "competitors_job"
  | "intersect";

export function mozCacheKey(
  kind: MozCacheKind,
  target: string,
  month: string,
): string {
  return `moz:${month}:${kind}:${target.trim().toLowerCase()}`;
}

export function parseMonthlyRowCap(value: string | undefined | null): number {
  return parseNonNegativeInt(value, MOZ_MONTHLY_ROW_CAP_DEFAULT);
}

export function parseMinIntervalMs(value: string | undefined | null): number {
  return parseNonNegativeInt(value, MOZ_MIN_INTERVAL_MS_DEFAULT);
}

function parseNonNegativeInt(
  value: string | undefined | null,
  fallback: number,
): number {
  if (!value?.trim()) return fallback;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.floor(n);
}

export function getMozConnectionStatus(input: {
  flagValue?: string | null;
  token?: string | null;
}): {
  connected: boolean;
  flaggedOn: boolean;
  hasToken: boolean;
  provider: typeof MOZ_PROVIDER;
  source: typeof MOZ_SOURCE;
  pulledAt: null;
  reason: string;
} {
  const flaggedOn = isMozEnabled(input.flagValue);
  const hasToken = Boolean(input.token?.trim());
  if (!flaggedOn || !hasToken) {
    return {
      connected: false,
      flaggedOn,
      hasToken,
      provider: MOZ_PROVIDER,
      source: MOZ_SOURCE,
      pulledAt: null,
      reason: MOZ_NOT_CONNECTED_FLAG_OFF,
    };
  }
  return {
    connected: true,
    flaggedOn: true,
    hasToken: true,
    provider: MOZ_PROVIDER,
    source: MOZ_SOURCE,
    pulledAt: null,
    reason: "connected",
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

type MozFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type MozRequest = {
  token: string;
  method: string;
  params: unknown;
  rowsCharged: number;
  cacheKey: string | null;
  force?: boolean;
  actualRowsCharged?: (payload: unknown) => number;
};

export type MozRunnerDeps = {
  fetch: MozFetch;
  store: MozCacheStore;
  throttle: MozThrottleState;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  cap?: number;
  minIntervalMs?: number;
};

/** Moz JSON-RPC request ids must match this; cache keys (URLs) do not. */
export const MOZ_JSONRPC_ID_PATTERN = /^[A-Za-z0-9-]{24,}$/;

/** A fresh request id. Never reuse the cache/dedupe key as the JSON-RPC id. */
export function createMozJsonRpcId(): string {
  return crypto.randomUUID();
}

function jsonRpcError(
  payload: unknown,
): { code: string; message: string } | null {
  if (!isRecord(payload) || !isRecord(payload.error)) return null;
  const code = payload.error.code;
  const message = payload.error.message;
  return {
    code:
      typeof code === "string" || typeof code === "number"
        ? String(code)
        : "unknown",
    message:
      typeof message === "string" && message.trim()
        ? message.slice(0, 300)
        : "JSON-RPC error",
  };
}

/**
 * Low-level JSON-RPC call used only when the flag is on, a token is present,
 * the monthly cache misses, and the cap allows it. Tests must inject `fetch`.
 */
export async function mozJsonRpc(
  request: MozRequest,
  deps: MozRunnerDeps,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  payload: unknown;
  rowsCharged: number;
}> {
  const { token, method, params, rowsCharged, cacheKey, force } = request;
  const now = deps.now ?? (() => new Date());
  const pulledAtDate = now();
  const month = utcMonth(pulledAtDate);
  if (!force && cacheKey) {
    const cached = await deps.store.get(cacheKey);
    if (cached && cached.month === month) {
      return {
        fromCache: true,
        pulledAt: cached.pulledAt,
        payload: cached.payload,
        rowsCharged: 0,
      };
    }
  }
  const used = await deps.store.monthRowsUsed(month);
  const cap = deps.cap ?? MOZ_MONTHLY_ROW_CAP_DEFAULT;
  if (rowsCharged > 0 && used + rowsCharged > cap) {
    throw new Error(
      `Moz monthly row cap reached (${used} used, ${rowsCharged} requested, cap ${cap}).`,
    );
  }
  const last = deps.throttle.lastRequestAtMs;
  const nowMs = pulledAtDate.getTime();
  const minIntervalMs = deps.minIntervalMs ?? MOZ_MIN_INTERVAL_MS_DEFAULT;
  // Paid calls only: free quota/metadata lookups may run on page load.
  if (
    rowsCharged > 0 &&
    last !== null &&
    minIntervalMs > 0 &&
    nowMs - last < minIntervalMs
  ) {
    const wait = minIntervalMs - (nowMs - last);
    await (deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))))(wait);
  }
  // Moz requires id to match ^[A-Za-z0-9-]{24,}$. The monthly cache key
  // (which includes the URL) is not a valid request id — keep them separate.
  const body = {
    jsonrpc: "2.0",
    id: createMozJsonRpcId(),
    method,
    params,
  };
  const fetchFn = deps.fetch;
  const response = await fetchFn(MOZ_ENDPOINT, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-moz-token": token,
    },
    body: JSON.stringify(body),
  });
  if (rowsCharged > 0) {
    deps.throttle.lastRequestAtMs = (
      deps.now ?? (() => new Date())
    )().getTime();
  }
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new Error(`Moz returned a non-JSON body (HTTP ${response.status})`);
  }
  if (!response.ok) {
    throw new Error(`Moz HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  // A JSON-RPC error (even on HTTP 200) is a failed call: do not write the
  // monthly cache or increment the row counter.
  const rpcError = jsonRpcError(payload);
  if (rpcError) {
    throw new Error(`Moz JSON-RPC error ${rpcError.code}: ${rpcError.message}`);
  }
  const pulledAt = pulledAtDate.toISOString();
  const charged = request.actualRowsCharged
    ? request.actualRowsCharged(payload)
    : rowsCharged;
  if (cacheKey) {
    await deps.store.set({
      key: cacheKey,
      month,
      pulledAt,
      rowsCharged: charged,
      payload,
    });
  }
  return { fromCache: false, pulledAt, payload, rowsCharged: charged };
}

export function memoryMozStore(): MozCacheStore & { entries: MozCacheEntry[] } {
  const entries: MozCacheEntry[] = [];
  const used = new Map<string, number>();
  return {
    entries,
    get(key) {
      return entries.find((e) => e.key === key) ?? null;
    },
    set(entry) {
      const i = entries.findIndex((e) => e.key === entry.key);
      if (i >= 0) entries[i] = entry;
      else entries.push(entry);
      if (entry.rowsCharged > 0) {
        used.set(entry.month, (used.get(entry.month) ?? 0) + entry.rowsCharged);
      }
    },
    monthRowsUsed(month) {
      return used.get(month) ?? 0;
    },
  };
}

/** Canonical site query + cache target: https://example.com/ */
export function normalizeMozSiteQuery(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return trimmed;
  try {
    const withProto = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const url = new URL(withProto);
    return `${url.protocol}//${url.hostname.toLowerCase()}/`;
  } catch {
    return trimmed.toLowerCase();
  }
}
