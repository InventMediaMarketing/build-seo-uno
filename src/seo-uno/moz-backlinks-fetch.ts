/**
 * Button-pulled Moz Backlinks list fetchers. Cache key stays separate
 * from the JSON-RPC id. Failed calls never cache or increment the ledger.
 * List methods reserve the 25-row limit and charge actual returned rows.
 */
import {
  MOZ_LIST_LIMIT,
  MOZ_METHOD_ANCHORS,
  MOZ_METHOD_GAINED,
  MOZ_METHOD_LINKS,
  MOZ_METHOD_LINKING_DOMAINS,
  MOZ_METHOD_LOST,
  MOZ_ROW_COST,
  mozCacheKey,
  mozJsonRpc,
  normalizeMozSiteQuery,
  cacheMonth,
  type MozCacheKind,
  type MozRunnerDeps,
} from "@/seo-uno/moz";
import type { MozPullOptions } from "@/seo-uno/moz-fetch";
import {
  listRowsCharged,
  parseAnchors,
  parseGainedDomains,
  parseLinkingDomains,
  parseLinks,
  parseLostDomains,
  type MozAnchorList,
  type MozGainedList,
  type MozLinkList,
  type MozLinkingDomainList,
  type MozLostList,
} from "@/seo-uno/moz-backlinks-parse";

/** Best link per linking root domain. Official acceptable value is `domain`. */
export const MOZ_LINK_LIST_SCOPE = "domain";

export const MOZ_LIST_FILTERS = ["external", "not_deleted"] as const;
export const MOZ_LIST_SORT = "source_domain_authority";

function siteQueryParams(query: string) {
  return { query, scope: "domain" as const };
}

async function fetchBacklinksList(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  input: {
    method: string;
    kind: MozCacheKind;
    reserved: number;
    field: string;
    data: Record<string, unknown>;
    force?: boolean;
  },
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  payload: unknown;
  query: string;
}> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const result = await mozJsonRpc(
    {
      token,
      method: input.method,
      params: { data: { site_query: siteQueryParams(query), ...input.data } },
      rowsCharged: input.reserved,
      cacheKey: mozCacheKey(input.kind, query, month),
      force: input.force,
      actualRowsCharged: (payload) =>
        listRowsCharged(payload, input.field, input.reserved),
    },
    deps,
  );
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    payload: result.payload,
    query,
  };
}

export async function fetchMozLinkingDomains(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  linkingDomains: MozLinkingDomainList;
  query: string;
}> {
  const result = await fetchBacklinksList(siteQuery, token, deps, {
    method: MOZ_METHOD_LINKING_DOMAINS,
    kind: "linking_domains",
    reserved: MOZ_ROW_COST.linkingDomains,
    field: "linking_domains",
    data: {
      options: {
        sort: MOZ_LIST_SORT,
        filters: [...MOZ_LIST_FILTERS],
      },
      offset: { limit: MOZ_LIST_LIMIT },
    },
    force: options?.force,
  });
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    linkingDomains: parseLinkingDomains(result.payload),
    query: result.query,
  };
}

export async function fetchMozLinks(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  links: MozLinkList;
  query: string;
}> {
  const result = await fetchBacklinksList(siteQuery, token, deps, {
    method: MOZ_METHOD_LINKS,
    kind: "links",
    reserved: MOZ_ROW_COST.links,
    field: "links",
    data: {
      options: {
        sort: MOZ_LIST_SORT,
        filters: [...MOZ_LIST_FILTERS],
        scope: MOZ_LINK_LIST_SCOPE,
      },
      offset: { limit: MOZ_LIST_LIMIT },
    },
    force: options?.force,
  });
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    links: parseLinks(result.payload),
    query: result.query,
  };
}

export async function fetchMozGainedDomains(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  gained: MozGainedList;
  query: string;
}> {
  const result = await fetchBacklinksList(siteQuery, token, deps, {
    method: MOZ_METHOD_GAINED,
    kind: "gained",
    reserved: MOZ_ROW_COST.gained,
    field: "gained_linking_domains",
    // begin_date / end_date left unset so Moz uses its default recent window.
    data: { offset: { limit: MOZ_LIST_LIMIT } },
    force: options?.force,
  });
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    gained: parseGainedDomains(result.payload),
    query: result.query,
  };
}

export async function fetchMozLostDomains(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  lost: MozLostList;
  query: string;
}> {
  const result = await fetchBacklinksList(siteQuery, token, deps, {
    method: MOZ_METHOD_LOST,
    kind: "lost",
    reserved: MOZ_ROW_COST.lost,
    field: "lost_linking_domains",
    data: { offset: { limit: MOZ_LIST_LIMIT } },
    force: options?.force,
  });
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    lost: parseLostDomains(result.payload),
    query: result.query,
  };
}

export async function fetchMozAnchors(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  anchors: MozAnchorList;
  query: string;
}> {
  const result = await fetchBacklinksList(siteQuery, token, deps, {
    method: MOZ_METHOD_ANCHORS,
    kind: "anchors",
    reserved: MOZ_ROW_COST.anchors,
    field: "anchor_texts",
    data: { offset: { limit: MOZ_LIST_LIMIT } },
    force: options?.force,
  });
  return {
    fromCache: result.fromCache,
    pulledAt: result.pulledAt,
    rowsCharged: result.rowsCharged,
    anchors: parseAnchors(result.payload),
    query: result.query,
  };
}
