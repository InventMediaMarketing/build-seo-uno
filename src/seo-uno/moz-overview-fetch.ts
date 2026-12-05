/**
 * Button-pulled Moz Domain Overview fetchers. Cache key stays separate
 * from the JSON-RPC id. Failed calls never cache or increment the ledger.
 * List methods reserve the limit and charge actual returned rows.
 */
import {
  MOZ_INTERSECT_LIMIT,
  MOZ_LIST_LIMIT,
  MOZ_LOCALE,
  MOZ_METHOD_INTERSECT,
  MOZ_METHOD_RANKING_COUNT,
  MOZ_METHOD_RANKING_LIST,
  MOZ_METHOD_TOP_PAGES,
  MOZ_ROW_COST,
  mozCacheKey,
  mozJsonRpc,
  normalizeMozSiteQuery,
  cacheMonth,
  type MozRunnerDeps,
} from "@/seo-uno/moz";
import type { MozPullOptions } from "@/seo-uno/moz-fetch";
import { listRowsCharged } from "@/seo-uno/moz-backlinks-parse";
import {
  intersectReservedRows,
  intersectRowsCharged,
  parseIntersect,
  parseRankingCount,
  parseRankingKeywords,
  parseTopPages,
  type MozIntersectList,
  type MozRankingCount,
  type MozRankingKeywordList,
  type MozTopPageList,
} from "@/seo-uno/moz-overview-parse";

function targetQuery(query: string) {
  return { query, scope: "domain" as const, locale: MOZ_LOCALE };
}

export async function fetchMozTopPages(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  topPages: MozTopPageList;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_TOP_PAGES,
      params: {
        data: {
          site_query: { query, scope: "domain" },
          options: { filter: "status_200", sort: "page_authority" },
          offset: { limit: MOZ_LIST_LIMIT },
        },
      },
      rowsCharged: MOZ_ROW_COST.topPages,
      cacheKey: mozCacheKey("top_pages", query, month),
      force: options?.force,
      actualRowsCharged: (payload) =>
        listRowsCharged(payload, "top_pages", MOZ_LIST_LIMIT),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    topPages: parseTopPages(result.payload),
    query,
  };
}

export async function fetchMozRankingCount(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  count: MozRankingCount;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_RANKING_COUNT,
      params: { data: { target_query: targetQuery(query) } },
      rowsCharged: MOZ_ROW_COST.rankingCount,
      cacheKey: mozCacheKey("ranking_count", query, month),
      force: options?.force,
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    count: parseRankingCount(result.payload),
    query,
  };
}

export async function fetchMozRankingList(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  keywords: MozRankingKeywordList;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_RANKING_LIST,
      params: {
        data: {
          target_query: targetQuery(query),
          options: { sort: "rank" },
          page: { n: 0, limit: MOZ_LIST_LIMIT },
        },
      },
      rowsCharged: MOZ_ROW_COST.rankingList,
      cacheKey: mozCacheKey("ranking_list", query, month),
      force: options?.force,
      actualRowsCharged: (payload) =>
        listRowsCharged(payload, "ranking_keywords", MOZ_LIST_LIMIT),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    keywords: parseRankingKeywords(result.payload),
    query,
  };
}

export async function fetchMozIntersect(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  competitorDomains: string[],
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  intersect: MozIntersectList;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const domains = competitorDomains.slice(0, 2);
  if (domains.length === 0) {
    throw new Error("Need competitors before a link-gap pull.");
  }
  const reserved = intersectReservedRows(domains.length);
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_INTERSECT,
      params: {
        data: {
          is_linking_to: domains.map((domain) => ({
            query: domain,
            scope: "domain",
          })),
          not_linking_to: [{ query, scope: "domain" }],
          options: {
            scope: "domain",
            sort: "source_domain_authority",
          },
          offset: { limit: MOZ_INTERSECT_LIMIT },
        },
      },
      rowsCharged: reserved,
      cacheKey: mozCacheKey("intersect", query, month),
      force: options?.force,
      actualRowsCharged: (payload) => intersectRowsCharged(payload, reserved),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    intersect: parseIntersect(result.payload, domains),
    query,
  };
}
