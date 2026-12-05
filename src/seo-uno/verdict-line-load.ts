/**
 * Load a project verdict from already-stored SerpApi cache and, when
 * present, a stored PageSpeed result. This module never calls SerpApi,
 * PageSpeed Insights, Moz, DataForSEO, or GSC.
 */
import { isCachedRow, isRecord } from "@/seo-uno/serpapi-parse";
import {
  cacheKey,
  type SerpApiEngine,
  type SerpApiRow,
} from "@/seo-uno/serpapi";

const VERDICT_SERP_SOURCE = "SerpApi cached search";
const VERDICT_SERP_PROVIDER = "SerpApi";
import {
  buildVerdictLine,
  normalizeHost,
  serpFromStoredRows,
  type VerdictLine,
  type GoogleConnectionStatus,
  type VerdictSerpInput,
  type VerdictSpeedInput,
} from "@/seo-uno/verdict-line";

export type VerdictCacheStore = {
  get(key: string): Promise<string | null> | string | null;
  list?: (opts: {
    prefix: string;
  }) => Promise<{ keys: Array<{ name: string }> }>;
};

export type VerdictLoadInput = {
  siteHost: string;
  store?: VerdictCacheStore | null;
  speed?: VerdictSpeedInput | null;
  query?: string;
  location?: string;
  engine?: SerpApiEngine;
  gsc?: GoogleConnectionStatus | null;
  ga4?: GoogleConnectionStatus | null;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
};

const CACHE_PREFIX = "serpapi:cache:";

export type CachedSerp = {
  engine: string;
  query: string;
  location: string;
  pulledAt: string;
  rows: SerpApiRow[];
};

function parseCached(
  raw: string | null,
): { pulledAt: string; rows: SerpApiRow[] } | null {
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

function parseCacheKey(key: string): {
  engine: string;
  query: string;
  location: string;
} | null {
  if (!key.startsWith(CACHE_PREFIX)) return null;
  const rest = key.slice(CACHE_PREFIX.length);
  const first = rest.indexOf(":");
  const last = rest.lastIndexOf(":");
  if (first <= 0 || last <= first) return null;
  return {
    engine: rest.slice(0, first),
    query: rest.slice(first + 1, last),
    location: rest.slice(last + 1),
  };
}

async function readCached(
  store: VerdictCacheStore,
  key: string,
): Promise<CachedSerp | null> {
  const parts = parseCacheKey(key);
  const cached = parseCached(await Promise.resolve(store.get(key)));
  if (!parts || !cached) return null;
  return { ...parts, ...cached };
}

function preferCached(
  entries: CachedSerp[],
  siteHost: string,
): CachedSerp | null {
  const google = entries.filter((entry) => entry.engine === "google");
  const pool = google.length > 0 ? google : entries;
  if (pool.length === 0) return null;
  const withSite = pool.filter(
    (entry) =>
      serpFromStoredRows({
        query: entry.query,
        location: entry.location,
        siteHost,
        rows: entry.rows,
        pulledAt: entry.pulledAt,
        source: VERDICT_SERP_SOURCE,
        provider: VERDICT_SERP_PROVIDER,
      }).siteOnSerp,
  );
  const pick = (withSite.length > 0 ? withSite : pool).slice();
  pick.sort((a, b) => Date.parse(b.pulledAt) - Date.parse(a.pulledAt));
  return pick[0] ?? null;
}

export async function loadCachedSerp(
  input: VerdictLoadInput,
): Promise<CachedSerp | null> {
  void input.fetch;
  const siteHost = normalizeHost(input.siteHost);
  if (!input.store || !siteHost) return null;
  const found: CachedSerp[] = [];
  if (input.query) {
    const engine = input.engine ?? "google";
    const location = input.location ?? "";
    const key = cacheKey(engine, input.query, location);
    const cached = await readCached(input.store, key);
    if (cached) found.push(cached);
  }
  if (found.length === 0 && input.store.list) {
    const listed = await input.store.list({ prefix: CACHE_PREFIX });
    for (const item of listed.keys) {
      const cached = await readCached(input.store, item.name);
      if (cached) found.push(cached);
    }
  }
  return preferCached(found, siteHost);
}

export function serpInputFromCached(
  cached: CachedSerp,
  siteHost: string,
): VerdictSerpInput {
  return serpFromStoredRows({
    query: cached.query,
    location: cached.location,
    siteHost,
    rows: cached.rows,
    pulledAt: cached.pulledAt,
    source: VERDICT_SERP_SOURCE,
    provider: VERDICT_SERP_PROVIDER,
  });
}

export async function loadVerdictLine(
  input: VerdictLoadInput,
): Promise<VerdictLine> {
  // The optional fetch hook is accepted only so tests can prove it is unused.
  const cached = await loadCachedSerp(input);
  const siteHost = normalizeHost(input.siteHost);
  const serp =
    cached && siteHost ? serpInputFromCached(cached, siteHost) : null;
  return buildVerdictLine({
    serp,
    speed: input.speed ?? null,
    gsc: input.gsc ?? null,
    ga4: input.ga4 ?? null,
  });
}
