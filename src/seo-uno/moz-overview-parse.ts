/**
 * Map only fields Moz actually returns for Domain Overview methods.
 * Null stays null. Rank groups are sums of official rank_N fields only.
 */

import {
  isCachedMappedList,
  isCachedRecord,
  readMozCachedView,
} from "@/seo-uno/moz-cached-view";
import { toMozNumber, type MozSiteSuggestion } from "@/seo-uno/moz-parse";
import { MOZ_INTERSECT_LIMIT, MOZ_LIST_LIMIT } from "@/seo-uno/moz";

export type MozTopPageRow = {
  page: string | null;
  title: string | null;
  pageAuthority: number | null;
  linkingDomains: number | null;
  externalLinkingPages: number | null;
  httpCode: number | null;
  lastCrawled: string | null;
};

export type MozTopPageList = {
  rows: MozTopPageRow[];
  suggestion: MozSiteSuggestion;
};

export type MozRankingCount = {
  total: number | null;
  positions1to3: number | null;
  positions4to10: number | null;
  positions11to20: number | null;
  positions21to50: number | null;
  suggestion: MozSiteSuggestion;
};

export type MozRankingKeywordRow = {
  keyword: string | null;
  rankPosition: number | null;
  rankingPage: string | null;
  volume: number | null;
  difficulty: number | null;
};

export type MozRankingKeywordList = {
  rows: MozRankingKeywordRow[];
  suggestion: MozSiteSuggestion;
};

export type MozCompetitorRow = {
  domain: string | null;
  domainAuthority: number | null;
  relevance: number | null;
  overlap: number | null;
  proximity: number | null;
  rivalry: number | null;
  keywords: string[];
};

export type MozCompetitorList = {
  rows: MozCompetitorRow[];
  suggestion: MozSiteSuggestion;
};

export type MozIntersectRow = {
  domain: string | null;
  page: string | null;
  title: string | null;
  domainAuthority: number | null;
  spamScore: number | null;
  linksTo: string[];
  exampleSourcePage: string | null;
  matchingSourcePageCount: number | null;
};

export type MozIntersectList = {
  rows: MozIntersectRow[];
  targetCount: number;
  suggestion: MozSiteSuggestion;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toMozString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  return null;
}

function resultBody(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {};
  const result = isRecord(payload.result) ? payload.result : payload;
  return isRecord(result) ? result : {};
}

export function suggestionFromTargetOrSite(
  payload: unknown,
): MozSiteSuggestion {
  const body = resultBody(payload);
  const queryObj =
    (isRecord(body.target_query) ? body.target_query : null) ??
    (isRecord(body.site_query) ? body.site_query : null);
  if (!queryObj) return null;
  const raw = queryObj.site_query_suggestion ?? queryObj.suggestion;
  if (typeof raw === "string" && raw.trim()) {
    return { query: raw.trim(), reason: null };
  }
  if (!isRecord(raw)) return null;
  const query = toMozString(raw.query);
  if (!query) return null;
  const reason = toMozString(raw.reason) ?? toMozString(raw.message);
  return { query, reason };
}

export function domainFromPage(page: string | null): string | null {
  if (!page) return null;
  try {
    const withProto = /^https?:\/\//i.test(page) ? page : `https://${page}`;
    return new URL(withProto).hostname;
  } catch {
    return page;
  }
}

function sumRanks(
  position: Record<string, unknown>,
  from: number,
  to: number,
): number | null {
  let total = 0;
  let seen = false;
  for (let rank = from; rank <= to; rank += 1) {
    const value = toMozNumber(position[`rank_${rank}`]);
    if (value === null) continue;
    seen = true;
    total += value;
  }
  return seen ? total : null;
}

export function parseTopPages(payload: unknown): MozTopPageList {
  const cached = readMozCachedView(payload, "top_pages");
  if (isCachedMappedList<MozTopPageList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.top_pages;
  const rows = Array.isArray(raw)
    ? raw.map((item) => {
        const row = isRecord(item) ? item : {};
        return {
          page: toMozString(row.page),
          title: toMozString(row.title),
          pageAuthority: toMozNumber(row.page_authority),
          linkingDomains: toMozNumber(row.root_domains_to_page),
          externalLinkingPages: toMozNumber(row.external_pages_to_page),
          httpCode: toMozNumber(row.http_code),
          lastCrawled: toMozString(row.last_crawled),
        };
      })
    : [];
  return { rows, suggestion: suggestionFromTargetOrSite(payload) };
}

export function parseRankingCount(payload: unknown): MozRankingCount {
  const cached = readMozCachedView(payload, "ranking_count");
  if (isCachedRecord<MozRankingCount>(cached)) return cached;
  const body = resultBody(payload);
  const count = isRecord(body.ranking_keyword_count)
    ? body.ranking_keyword_count
    : {};
  const position = isRecord(count.position) ? count.position : {};
  return {
    total: toMozNumber(count.total),
    positions1to3: sumRanks(position, 1, 3),
    positions4to10: sumRanks(position, 4, 10),
    positions11to20: sumRanks(position, 11, 20),
    positions21to50: sumRanks(position, 21, 50),
    suggestion: suggestionFromTargetOrSite(payload),
  };
}

export function parseRankingKeywords(payload: unknown): MozRankingKeywordList {
  const cached = readMozCachedView(payload, "ranking_list");
  if (isCachedMappedList<MozRankingKeywordList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.ranking_keywords;
  const rows = Array.isArray(raw)
    ? raw.map((item) => {
        const row = isRecord(item) ? item : {};
        return {
          keyword: toMozString(row.keyword),
          rankPosition: toMozNumber(row.rank_position),
          rankingPage: toMozString(row.ranking_page),
          volume: toMozNumber(row.volume),
          difficulty: toMozNumber(row.difficulty),
        };
      })
    : [];
  return { rows, suggestion: suggestionFromTargetOrSite(payload) };
}

export function parseCompetitors(payload: unknown): MozCompetitorList {
  const cached = readMozCachedView(payload, "competitors");
  if (isCachedMappedList<MozCompetitorList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.competitors;
  const rows = Array.isArray(raw)
    ? raw.map((item) => {
        const row = isRecord(item) ? item : {};
        const keywords = Array.isArray(row.keywords)
          ? row.keywords.filter(
              (word): word is string =>
                typeof word === "string" && word.trim() !== "",
            )
          : [];
        return {
          domain: toMozString(row.domain),
          domainAuthority: toMozNumber(row.domain_authority),
          relevance: toMozNumber(row.relevance),
          overlap: toMozNumber(row.overlap),
          proximity: toMozNumber(row.proximity),
          rivalry: toMozNumber(row.rivalry),
          keywords,
        };
      })
    : [];
  return { rows, suggestion: suggestionFromTargetOrSite(payload) };
}

export function competitorsByRelevance(
  rows: MozCompetitorRow[],
): MozCompetitorRow[] {
  const copy = rows.slice();
  for (let i = 1; i < copy.length; i += 1) {
    const current = copy[i];
    if (!current) continue;
    let j = i - 1;
    while (j >= 0) {
      const previous = copy[j];
      const left = previous?.relevance ?? Number.NEGATIVE_INFINITY;
      const right = current.relevance ?? Number.NEGATIVE_INFINITY;
      if (left >= right) break;
      copy[j + 1] = previous;
      j -= 1;
    }
    copy[j + 1] = current;
  }
  return copy;
}

export function topCompetitorDomains(
  rows: MozCompetitorRow[],
  limit = 2,
): string[] {
  const domains: string[] = [];
  for (const row of competitorsByRelevance(rows)) {
    if (!row.domain) continue;
    domains.push(row.domain);
    if (domains.length >= limit) break;
  }
  return domains;
}

export function intersectReservedRows(competitorCount: number): number {
  if (competitorCount <= 0) return 0;
  const linkingTo = Math.min(2, competitorCount);
  return (linkingTo + 1) * MOZ_INTERSECT_LIMIT;
}

export function parseIntersect(
  payload: unknown,
  competitorDomains: string[],
): MozIntersectList {
  const cached = readMozCachedView(payload, "intersect");
  if (isCachedMappedList<MozIntersectList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.link_intersects;
  const rows = Array.isArray(raw)
    ? raw.map((item) => {
        const row = isRecord(item) ? item : {};
        const indexes = Array.isArray(row.matching_target_indexes)
          ? row.matching_target_indexes
          : [];
        const linksTo: string[] = [];
        for (const index of indexes) {
          if (typeof index !== "number" || !Number.isInteger(index)) continue;
          const name = competitorDomains[index];
          if (name) linksTo.push(name);
        }
        const sources = Array.isArray(row.matching_source_pages)
          ? row.matching_source_pages
          : [];
        const first = isRecord(sources[0]) ? sources[0] : null;
        const page = toMozString(row.page);
        return {
          domain: domainFromPage(page),
          page,
          title: toMozString(row.title),
          domainAuthority: toMozNumber(row.domain_authority),
          spamScore: toMozNumber(row.spam_score),
          linksTo,
          exampleSourcePage: first ? toMozString(first.page) : null,
          matchingSourcePageCount: sources.length,
        };
      })
    : [];
  const isLinking = Array.isArray(body.is_linking_to) ? body.is_linking_to : [];
  const notLinking = Array.isArray(body.not_linking_to)
    ? body.not_linking_to
    : [];
  return {
    rows,
    targetCount: isLinking.length + notLinking.length,
    suggestion: suggestionFromTargetOrSite(payload),
  };
}

export function intersectRowsCharged(
  payload: unknown,
  reserved: number,
): number {
  const body = resultBody(payload);
  const rows = Array.isArray(body.link_intersects)
    ? body.link_intersects.length
    : 0;
  const isLinking = Array.isArray(body.is_linking_to)
    ? body.is_linking_to.length
    : 0;
  const notLinking = Array.isArray(body.not_linking_to)
    ? body.not_linking_to.length
    : 0;
  const n = isLinking + notLinking;
  if (rows <= 0 || n <= 0) return 0;
  return Math.min(rows * n, reserved);
}

export function rankingReservedRows(
  hasCount: boolean,
  hasList: boolean,
): number {
  const missing = (hasCount ? 0 : 1) + (hasList ? 0 : 1);
  if (missing === 1 && hasCount) return MOZ_LIST_LIMIT;
  if (missing === 1 && hasList) return 1;
  return 1 + MOZ_LIST_LIMIT;
}
