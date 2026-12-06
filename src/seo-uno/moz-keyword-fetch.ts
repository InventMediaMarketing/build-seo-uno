/**
 * Button-pulled keyword metrics and stored SERP. Cache key stays
 * separate from the JSON-RPC id. Failed calls never cache or increment
 * the ledger. Do not call metrics.generate or serp.generate here.
 */
import {
  MOZ_METHOD_KEYWORD_METRICS,
  MOZ_METHOD_KEYWORD_SERP,
  MOZ_ROW_COST,
  mozCacheKey,
  mozJsonRpc,
  cacheMonth,
  type MozCacheKind,
  type MozCacheStore,
  type MozRunnerDeps,
} from "@/seo-uno/moz";
import {
  mozKeywordTarget,
  mozKeywordSerpQuery,
} from "@/seo-uno/moz-keyword-query";
import type { MozPullOptions } from "@/seo-uno/moz-fetch";
import { readMozCachedEntry } from "@/seo-uno/moz-cache-month";
import {
  metricsRowsCharged,
  parseKeywordMetrics,
  parseKeywordSerp,
  serpRowsCharged,
  type MozKeywordMetrics,
  type MozSerpView,
} from "@/seo-uno/moz-keyword-parse";

export async function peekMozKeywordSection(
  store: MozCacheStore,
  kind: MozCacheKind,
  keyword: string,
  now?: Date,
) {
  const target = mozKeywordTarget(keyword);
  return readMozCachedEntry(
    store,
    (month) => mozCacheKey(kind, target, month),
    now ?? new Date(),
  );
}

export async function fetchMozKeywordMetrics(
  keyword: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  metrics: MozKeywordMetrics;
  query: string;
}> {
  const query = mozKeywordTarget(keyword);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_KEYWORD_METRICS,
      params: {
        data: {
          serp_query: mozKeywordSerpQuery(keyword),
          options: { include_intent: true },
        },
      },
      rowsCharged: MOZ_ROW_COST.kwMetrics,
      cacheKey: mozCacheKey("kw_metrics", query, month),
      force: options?.force,
      actualRowsCharged: (payload) => metricsRowsCharged(payload),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    metrics: parseKeywordMetrics(result.payload),
    query,
  };
}

export async function fetchMozKeywordSerp(
  keyword: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  serp: MozSerpView;
  query: string;
}> {
  const query = mozKeywordTarget(keyword);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_KEYWORD_SERP,
      params: {
        data: {
          serp_query: mozKeywordSerpQuery(keyword),
        },
      },
      rowsCharged: MOZ_ROW_COST.kwSerp,
      cacheKey: mozCacheKey("kw_serp", query, month),
      force: options?.force,
      actualRowsCharged: (payload) => serpRowsCharged(payload),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    serp: parseKeywordSerp(result.payload),
    query,
  };
}
