/**
 * seo.uno SerpApi adapter (mocked until SERPAPI_API_KEY exists).
 *
 * GET https://serpapi.com/search.json. Feature flag SEO_UNO_SERPAPI_ENABLED
 * stays OFF until the key is set. This module never sets a secret. Tests
 * and the default not-connected path make no live SerpApi calls.
 *
 * Config: SERPAPI_MONTHLY_CAP, default "250". Bad or missing values fall
 * back to 250. A hard KV counter refuses at the cap before any live call.
 * 24h cache is keyed on engine, query and location; cache hits do not
 * count against the cap. Every row carries source, provider and pulledAt.
 * Missing fields stay null or empty — nothing is invented.
 */

import { isSerpApiEnabled } from "@/seo-uno/flags";
import {
  isCachedRow,
  isRecord,
  parseCommerceRows,
  parseGoogleRows,
} from "@/seo-uno/serpapi-parse";
import {
  SERPAPI_CACHE_TTL_MS,
  SERPAPI_ENDPOINT,
  SERPAPI_MONTHLY_CAP_DEFAULT,
  SERPAPI_PROVIDER,
  SERPAPI_SOURCE,
  buildSerpApiSearchParams,
  type SerpApiEngine,
} from "@/seo-uno/serpapi-constants";

export {
  SERPAPI_ENDPOINT,
  SERPAPI_ENGINES,
  SERPAPI_MONTHLY_CAP_DEFAULT,
  SERPAPI_PROVIDER,
  SERPAPI_SOURCE,
  type SerpApiEngine,
} from "@/seo-uno/serpapi-constants";
export { parseGoogleRows } from "@/seo-uno/serpapi-parse";
export const SERPAPI_NOT_CONNECTED_FLAG_OFF =
  "flagged off: SEO_UNO_SERPAPI_ENABLED is not on, and SERPAPI_API_KEY is unset. No SerpApi calls are made. Roman will set the key from a secret card later.";

export const SERPAPI_CAP_REACHED =
  "SerpApi monthly search cap reached. No live call was made.";

export type SerpApiKvStore = {
  get(key: string): Promise<string | null> | string | null;
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void> | void;
};

export type OrganicRow = {
  kind: "organic";
  position: number | null;
  title: string | null;
  link: string | null;
  displayedLink: string | null;
  snippet: string | null;
  source: typeof SERPAPI_SOURCE;
  provider: typeof SERPAPI_PROVIDER;
  pulledAt: string;
};

export type FeatureRow = {
  kind: "feature";
  feature:
    | "ai_overview"
    | "people_also_ask"
    | "featured_snippet"
    | "local_pack";
  title: string | null;
  snippet: string | null;
  link: string | null;
  source: typeof SERPAPI_SOURCE;
  provider: typeof SERPAPI_PROVIDER;
  pulledAt: string;
};

export type CommerceRow = {
  kind: "commerce";
  engine: Exclude<SerpApiEngine, "google">;
  position: number | null;
  title: string | null;
  link: string | null;
  price: string | null;
  seller: string | null;
  source: typeof SERPAPI_SOURCE;
  provider: typeof SERPAPI_PROVIDER;
  pulledAt: string;
};

export type SerpApiRow = OrganicRow | FeatureRow | CommerceRow;

export type SerpApiStatus = {
  connected: boolean;
  flaggedOn: boolean;
  hasKey: boolean;
  provider: typeof SERPAPI_PROVIDER;
  source: typeof SERPAPI_SOURCE;
  pulledAt: null;
  reason: string;
  monthlyCap: number;
  searchesUsed: number;
  searchesLeft: number;
};

export type SerpApiResult = {
  ok: boolean;
  blocked: boolean;
  fromCache: boolean;
  reason: string;
  engine: SerpApiEngine;
  query: string;
  location: string;
  provider: typeof SERPAPI_PROVIDER;
  source: typeof SERPAPI_SOURCE;
  pulledAt: string | null;
  rows: SerpApiRow[];
  monthlyCap: number;
  searchesUsed: number;
  searchesLeft: number;
};

type SerpFetch = (input: string, init?: RequestInit) => Promise<Response>;

export type SerpApiRequest = {
  engine: SerpApiEngine;
  query: string;
  location: string;
  apiKey: string;
};

export type SerpApiDeps = {
  fetch: SerpFetch;
  store: SerpApiKvStore;
  now?: () => Date;
  cap?: number;
};

export function parseMonthlySearchCap(
  value: string | undefined | null,
): number {
  if (!value?.trim()) return SERPAPI_MONTHLY_CAP_DEFAULT;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return SERPAPI_MONTHLY_CAP_DEFAULT;
  return Math.floor(n);
}

export function utcMonth(now: Date): string {
  return now.toISOString().slice(0, 7);
}

export function usageKey(month: string): string {
  return `serpapi:usage:${month}`;
}

export function cacheKey(
  engine: SerpApiEngine,
  query: string,
  location: string,
): string {
  const q = query.trim().toLowerCase();
  const loc = location.trim().toLowerCase();
  return `serpapi:cache:${engine}:${q}:${loc}`;
}

export function getSerpApiConnectionStatus(input: {
  flagValue?: string | null;
  apiKey?: string | null;
  capRaw?: string | null;
  searchesUsed?: number;
}): SerpApiStatus {
  const flaggedOn = isSerpApiEnabled(input.flagValue);
  const hasKey = Boolean(input.apiKey?.trim());
  const monthlyCap = parseMonthlySearchCap(input.capRaw);
  const searchesUsed = Math.max(0, input.searchesUsed ?? 0);
  const searchesLeft = Math.max(0, monthlyCap - searchesUsed);
  if (!flaggedOn || !hasKey) {
    return {
      connected: false,
      flaggedOn,
      hasKey,
      provider: SERPAPI_PROVIDER,
      source: SERPAPI_SOURCE,
      pulledAt: null,
      reason: SERPAPI_NOT_CONNECTED_FLAG_OFF,
      monthlyCap,
      searchesUsed,
      searchesLeft,
    };
  }
  return {
    connected: true,
    flaggedOn: true,
    hasKey: true,
    provider: SERPAPI_PROVIDER,
    source: SERPAPI_SOURCE,
    pulledAt: null,
    reason: "connected",
    monthlyCap,
    searchesUsed,
    searchesLeft,
  };
}

type CachedPayload = {
  pulledAt: string;
  rows: SerpApiRow[];
};

function parseCached(raw: string | null): CachedPayload | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (typeof parsed.pulledAt !== "string" || !Array.isArray(parsed.rows)) {
      return null;
    }
    const rows = parsed.rows.filter(isCachedRow);
    if (rows.length !== parsed.rows.length) return null;
    return { pulledAt: parsed.pulledAt, rows };
  } catch {
    return null;
  }
}

async function readUsage(
  store: SerpApiKvStore,
  month: string,
): Promise<number> {
  const raw = await store.get(usageKey(month));
  if (!raw?.trim()) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export async function runSerpApiSearch(
  request: SerpApiRequest,
  deps: SerpApiDeps,
  connection: { flagValue?: string | null; capRaw?: string | null },
): Promise<SerpApiResult> {
  const now = deps.now ?? (() => new Date());
  const at = now();
  const month = utcMonth(at);
  const cap = deps.cap ?? parseMonthlySearchCap(connection.capRaw);
  const used = await readUsage(deps.store, month);
  const left = Math.max(0, cap - used);
  const status = getSerpApiConnectionStatus({
    flagValue: connection.flagValue,
    apiKey: request.apiKey,
    capRaw: connection.capRaw,
    searchesUsed: used,
  });
  const query = request.query.trim();
  const location = request.location.trim();
  const base: Pick<
    SerpApiResult,
    | "engine"
    | "query"
    | "location"
    | "provider"
    | "source"
    | "monthlyCap"
    | "searchesUsed"
    | "searchesLeft"
  > = {
    engine: request.engine,
    query,
    location,
    provider: SERPAPI_PROVIDER,
    source: SERPAPI_SOURCE,
    monthlyCap: cap,
    searchesUsed: used,
    searchesLeft: left,
  };

  if (!status.connected) {
    return {
      ...base,
      ok: false,
      blocked: false,
      fromCache: false,
      reason: status.reason,
      pulledAt: null,
      rows: [],
    };
  }

  const key = cacheKey(request.engine, query, location);
  const cached = parseCached(await deps.store.get(key));
  if (cached) {
    const age = at.getTime() - Date.parse(cached.pulledAt);
    if (Number.isFinite(age) && age >= 0 && age < SERPAPI_CACHE_TTL_MS) {
      return {
        ...base,
        ok: true,
        blocked: false,
        fromCache: true,
        reason: "cache hit (24h); not counted against the monthly cap",
        pulledAt: cached.pulledAt,
        rows: cached.rows,
      };
    }
  }

  if (used >= cap) {
    return {
      ...base,
      ok: false,
      blocked: true,
      fromCache: false,
      reason: `${SERPAPI_CAP_REACHED} Used ${used} of ${cap}.`,
      pulledAt: null,
      rows: [],
    };
  }

  const url = new URL(SERPAPI_ENDPOINT);
  const params = buildSerpApiSearchParams({
    engine: request.engine,
    query,
    location,
  });
  params.set("api_key", request.apiKey);
  url.search = params.toString();

  const fetchFn = deps.fetch;
  const response = await fetchFn(url.toString(), { method: "GET" });
  const text = await response.text();
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    // Failed call: do not increment usage or write the cache.
    return {
      ...base,
      ok: false,
      blocked: true,
      fromCache: false,
      reason: `SerpApi returned a non-JSON body (HTTP ${response.status})`,
      pulledAt: null,
      rows: [],
    };
  }

  const rpcError =
    isRecord(payload) && typeof payload.error === "string"
      ? payload.error
      : null;
  // HTTP errors and error bodies are failed calls: never increment Used
  // and never write the cache. (SerpApi may still bill some 400s on their
  // side; the in-app counter only counts successful searches.)
  if (!response.ok || rpcError) {
    return {
      ...base,
      ok: false,
      blocked: true,
      fromCache: false,
      reason: rpcError
        ? `SerpApi HTTP ${response.status}: ${rpcError}`
        : `SerpApi HTTP ${response.status}`,
      pulledAt: null,
      rows: [],
    };
  }

  const pulledAt = at.toISOString();
  const nextUsed = used + 1;
  await deps.store.put(usageKey(month), String(nextUsed), {
    expirationTtl: 60 * 60 * 24 * 40,
  });

  const rows =
    request.engine === "google"
      ? parseGoogleRows(payload, pulledAt)
      : parseCommerceRows(request.engine, payload, pulledAt);

  await deps.store.put(
    key,
    JSON.stringify({ pulledAt, rows } satisfies CachedPayload),
    { expirationTtl: Math.ceil(SERPAPI_CACHE_TTL_MS / 1000) },
  );

  return {
    ...base,
    ok: true,
    blocked: false,
    fromCache: false,
    reason: "live",
    pulledAt,
    rows,
    searchesUsed: nextUsed,
    searchesLeft: Math.max(0, cap - nextUsed),
  };
}
