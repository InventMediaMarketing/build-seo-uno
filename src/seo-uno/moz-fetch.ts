/**
 * Button-pulled Moz hub fetchers. Cache key stays separate from the
 * JSON-RPC id. Failed calls never cache or increment the ledger.
 */
import { readMozCachedEntry } from "@/seo-uno/moz-cache-month";
import {
  MOZ_METHOD_BRAND_AUTHORITY,
  MOZ_METHOD_DISTRIBUTIONS,
  MOZ_METHOD_HISTORIES,
  MOZ_METHOD_INDEX,
  MOZ_METHOD_QUOTA,
  MOZ_METHOD_SITE_METRICS,
  MOZ_ROW_COST,
  mozCacheKey,
  mozJsonRpc,
  normalizeMozSiteQuery,
  cacheMonth,
  type MozCacheEntry,
  type MozCacheKind,
  type MozCacheStore,
  type MozRunnerDeps,
} from "@/seo-uno/moz";
import {
  MOZ_HISTORY_SERIES,
  historyRowsCharged,
  parseBrandAuthority,
  parseDistributions,
  parseHistories,
  parseIndexFreshness,
  parseQuota,
  parseSiteMetrics,
  type MozBrandAuthority,
  type MozDistributions,
  type MozHistories,
  type MozIndexFreshness,
  type MozQuotaSlice,
  type MozSiteMetrics,
} from "@/seo-uno/moz-parse";

export type MozPullOptions = {
  force?: boolean;
};

export async function peekMozSection(
  store: MozCacheStore,
  kind: MozCacheKind,
  siteQuery: string,
  now?: Date,
): Promise<MozCacheEntry | null> {
  const query = normalizeMozSiteQuery(siteQuery);
  return readMozCachedEntry(
    store,
    (month) => mozCacheKey(kind, query, month),
    now ?? new Date(),
  );
}

export async function fetchMozSiteMetrics(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  metrics: MozSiteMetrics;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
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
      force: options?.force,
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

export async function fetchMozDistributions(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  distributions: MozDistributions;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_DISTRIBUTIONS,
      params: {
        data: {
          site_query: { query, scope: "domain" },
        },
      },
      rowsCharged: MOZ_ROW_COST.distributions,
      cacheKey: mozCacheKey("distributions", query, month),
      force: options?.force,
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    distributions: parseDistributions(result.payload),
    query,
  };
}

export async function fetchMozHistories(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  histories: MozHistories;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_HISTORIES,
      params: {
        data: {
          site_query: { query, scope: "domain" },
          get_monthly_history_values_for: MOZ_HISTORY_SERIES.map(
            (series) => series.metricName,
          ),
        },
      },
      rowsCharged: MOZ_ROW_COST.history,
      cacheKey: mozCacheKey("history", query, month),
      force: options?.force,
      actualRowsCharged: historyRowsCharged,
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    histories: parseHistories(result.payload),
    query,
  };
}

export async function fetchMozBrandAuthority(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  brand: MozBrandAuthority;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_BRAND_AUTHORITY,
      params: {
        data: {
          site_query: { query, scope: "domain" },
        },
      },
      rowsCharged: MOZ_ROW_COST.brandAuthority,
      cacheKey: mozCacheKey("brand", query, month),
      force: options?.force,
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    brand: parseBrandAuthority(result.payload),
    query,
  };
}

export async function fetchMozQuota(
  path: string,
  token: string,
  deps: MozRunnerDeps,
): Promise<{
  pulledAt: string;
  rowsCharged: number;
  quota: MozQuotaSlice;
}> {
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_QUOTA,
      params: { data: { path } },
      rowsCharged: MOZ_ROW_COST.quota,
      cacheKey: null,
    },
    deps,
  );
  return {
    pulledAt: result.pulledAt,
    rowsCharged: 0,
    quota: parseQuota(result.payload, path),
  };
}

export async function fetchMozIndex(
  token: string,
  deps: MozRunnerDeps,
): Promise<{
  pulledAt: string;
  rowsCharged: number;
  index: MozIndexFreshness;
}> {
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_INDEX,
      params: { data: {} },
      rowsCharged: MOZ_ROW_COST.index,
      cacheKey: null,
    },
    deps,
  );
  return {
    pulledAt: result.pulledAt,
    rowsCharged: 0,
    index: parseIndexFreshness(result.payload),
  };
}
