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
 *   MOZ_MONTHLY_ROW_CAP, default "45"
 *   MOZ_MIN_INTERVAL_MS, default "10000"
 * Raise the cap if the Moz plan allows it. Monthly cache stays: never
 * re-pull the same URL or keyword within a calendar month (UTC).
 * Endpoints, in order:
 *   1. data.site.metrics.fetch (DA, PA, spam score) — 1 row
 *   2. data.site.metrics.brand.authority.fetch — 1 row
 *   3. data.keyword.metrics.fetch (include_intent: false) — 4 rows
 */

import { isMozEnabled } from "@/seo-uno/flags";

export const MOZ_PROVIDER = "Moz";
export const MOZ_SOURCE = "Moz API JSON-RPC https://api.moz.com/jsonrpc";
export const MOZ_ENDPOINT = "https://api.moz.com/jsonrpc";
export const MOZ_MONTHLY_ROW_CAP_DEFAULT = 45;
export const MOZ_MIN_INTERVAL_MS_DEFAULT = 10_000;

export const MOZ_METHOD_SITE_METRICS = "data.site.metrics.fetch";
export const MOZ_METHOD_BRAND_AUTHORITY =
  "data.site.metrics.brand.authority.fetch";
export const MOZ_METHOD_KEYWORD_METRICS = "data.keyword.metrics.fetch";

export const MOZ_ROW_COST = {
  siteMetrics: 1,
  brandAuthority: 1,
  keywordMetrics: 4,
} as const;

export const MOZ_NOT_CONNECTED_FLAG_OFF =
  "flagged off: SEO_UNO_MOZ_ENABLED is not on, and MOZ_API_TOKEN is unset. No Moz calls are made. Roman will set the token from a secret card later.";

export type MozSiteMetrics = {
  domainAuthority: number | null;
  pageAuthority: number | null;
  spamScore: number | null;
};

export type MozCacheEntry = {
  key: string;
  month: string; // YYYY-MM UTC
  pulledAt: string;
  rowsCharged: number;
  payload: unknown;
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

export function mozCacheKey(
  kind: "site" | "brand" | "keyword",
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

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

export function parseSiteMetrics(payload: unknown): MozSiteMetrics {
  const result = isRecord(payload) ? payload.result : payload;
  const metrics =
    isRecord(result) && isRecord(result.site_metrics)
      ? result.site_metrics
      : isRecord(result)
        ? result
        : {};
  return {
    domainAuthority:
      toNumber(metrics.domain_authority) ??
      toNumber(metrics.domain_authority_score),
    pageAuthority:
      toNumber(metrics.page_authority) ??
      toNumber(metrics.page_authority_score),
    spamScore:
      toNumber(metrics.spam_score) ?? toNumber(metrics.spam_score_score),
  };
}

type MozFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type MozRequest = {
  token: string;
  method: string;
  params: unknown;
  rowsCharged: number;
  cacheKey: string;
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
  const { token, method, params, rowsCharged, cacheKey } = request;
  const now = deps.now ?? (() => new Date());
  const pulledAtDate = now();
  const month = utcMonth(pulledAtDate);
  const cached = await deps.store.get(cacheKey);
  if (cached && cached.month === month) {
    return {
      fromCache: true,
      pulledAt: cached.pulledAt,
      payload: cached.payload,
      rowsCharged: 0,
    };
  }
  const used = await deps.store.monthRowsUsed(month);
  const cap = deps.cap ?? MOZ_MONTHLY_ROW_CAP_DEFAULT;
  if (used + rowsCharged > cap) {
    throw new Error(
      `Moz monthly row cap reached (${used} used, ${rowsCharged} requested, cap ${cap}).`,
    );
  }
  const last = deps.throttle.lastRequestAtMs;
  const nowMs = pulledAtDate.getTime();
  const minIntervalMs = deps.minIntervalMs ?? MOZ_MIN_INTERVAL_MS_DEFAULT;
  if (last !== null && minIntervalMs > 0 && nowMs - last < minIntervalMs) {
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
  deps.throttle.lastRequestAtMs = (deps.now ?? (() => new Date()))().getTime();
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
  await deps.store.set({
    key: cacheKey,
    month,
    pulledAt,
    rowsCharged,
    payload,
  });
  return { fromCache: false, pulledAt, payload, rowsCharged };
}

export function memoryMozStore(): MozCacheStore & { entries: MozCacheEntry[] } {
  const entries: MozCacheEntry[] = [];
  return {
    entries,
    get(key) {
      return entries.find((e) => e.key === key) ?? null;
    },
    set(entry) {
      const i = entries.findIndex((e) => e.key === entry.key);
      if (i >= 0) entries[i] = entry;
      else entries.push(entry);
    },
    monthRowsUsed(month) {
      return entries
        .filter((e) => e.month === month)
        .reduce((sum, e) => sum + e.rowsCharged, 0);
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

export function mozUsageKey(month: string): string {
  return `moz:usage:${month}`;
}

export type MozKvBinding = {
  get(key: string): Promise<string | null> | string | null;
  put(key: string, value: string): Promise<void> | void;
};

function parseCacheEntry(value: unknown): MozCacheEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.key !== "string" || typeof value.month !== "string") {
    return null;
  }
  if (
    typeof value.pulledAt !== "string" ||
    typeof value.rowsCharged !== "number"
  ) {
    return null;
  }
  return {
    key: value.key,
    month: value.month,
    pulledAt: value.pulledAt,
    rowsCharged: value.rowsCharged,
    payload: value.payload,
  };
}

/** Production KV-backed cache and monthly row counter. */
export function createKvMozStore(kv: MozKvBinding): MozCacheStore {
  return {
    async get(key) {
      const raw = await kv.get(key);
      if (!raw) return null;
      try {
        return parseCacheEntry(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    async set(entry) {
      await kv.put(entry.key, JSON.stringify(entry));
      if (entry.rowsCharged > 0) {
        const used = await this.monthRowsUsed(entry.month);
        await kv.put(
          mozUsageKey(entry.month),
          String(used + entry.rowsCharged),
        );
      }
    },
    async monthRowsUsed(month) {
      const raw = await kv.get(mozUsageKey(month));
      if (!raw?.trim()) return 0;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
    },
  };
}

export async function fetchMozSiteMetrics(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  metrics: MozSiteMetrics;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = utcMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_SITE_METRICS,
      params: {
        data: {
          site_query: { query, scope: "domain" },
        },
      },
      rowsCharged: MOZ_ROW_COST.siteMetrics,
      cacheKey: mozCacheKey("site", query, month),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    metrics: parseSiteMetrics(result.payload),
    query,
  };
}
