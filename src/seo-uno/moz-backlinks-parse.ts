/**
 * Map only fields Moz actually returns for Backlinks list methods.
 * Null stays null. Spam −1 is preserved for the UI label. Forests of
 * inbound/outbound counts on source site_metrics are dropped.
 */

import {
  isCachedMappedList,
  readMozCachedView,
} from "@/seo-uno/moz-cached-view";
import { toMozNumber, type MozSiteSuggestion } from "@/seo-uno/moz-parse";
import { MOZ_LIST_LIMIT } from "@/seo-uno/moz";

export type MozLinkingDomainRow = {
  rootDomain: string | null;
  title: string | null;
  domainAuthority: number | null;
  spamScore: number | null;
  linkPropensity: number | null;
  targetedPages: number | null;
  targetedNofollowPages: number | null;
  targetedRedirectPages: number | null;
  targetedDeletedPages: number | null;
};

export type MozLinkRow = {
  sourcePage: string | null;
  sourceDomain: string | null;
  sourceTitle: string | null;
  domainAuthority: number | null;
  pageAuthority: number | null;
  spamScore: number | null;
  anchorText: string | null;
  targetPage: string | null;
  dateFirstSeen: string | null;
  dateLastSeen: string | null;
  dateDisappeared: string | null;
  nofollow: boolean | null;
  redirect: boolean | null;
  relCanonical: boolean | null;
  viaRedirect: boolean | null;
  viaRelCanonical: boolean | null;
};

export type MozGainedDomainRow = {
  rootDomain: string | null;
  title: string | null;
  domainAuthority: number | null;
  spamScore: number | null;
  targetedPages: number | null;
  dateGained: string | null;
};

export type MozLostDomainRow = {
  rootDomain: string | null;
  title: string | null;
  domainAuthority: number | null;
  spamScore: number | null;
  targetedPages: number | null;
  dateLost: string | null;
};

export type MozAnchorRow = {
  text: string | null;
  externalRootDomains: number | null;
  externalPages: number | null;
};

export type MozLinkingDomainList = {
  rows: MozLinkingDomainRow[];
  suggestion: MozSiteSuggestion;
};

export type MozLinkList = {
  rows: MozLinkRow[];
  suggestion: MozSiteSuggestion;
};

export type MozGainedList = {
  rows: MozGainedDomainRow[];
  suggestion: MozSiteSuggestion;
};

export type MozLostList = {
  rows: MozLostDomainRow[];
  suggestion: MozSiteSuggestion;
};

export type MozAnchorList = {
  rows: MozAnchorRow[];
  suggestion: MozSiteSuggestion;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toMozString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  return null;
}

function toMozBool(value: unknown): boolean | null {
  if (typeof value === "boolean") return value;
  return null;
}

function resultBody(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {};
  const result = isRecord(payload.result) ? payload.result : payload;
  return isRecord(result) ? result : {};
}

function metricsOf(row: Record<string, unknown>): Record<string, unknown> {
  return isRecord(row.site_metrics) ? row.site_metrics : {};
}

function suggestionOf(payload: unknown): MozSiteSuggestion {
  const body = resultBody(payload);
  const siteQuery = isRecord(body.site_query) ? body.site_query : null;
  if (!siteQuery) return null;
  const raw = siteQuery.site_query_suggestion ?? siteQuery.suggestion;
  if (typeof raw === "string" && raw.trim()) {
    return { query: raw.trim(), reason: null };
  }
  if (!isRecord(raw)) return null;
  const query = toMozString(raw.query);
  if (!query) return null;
  const reason = toMozString(raw.reason) ?? toMozString(raw.message);
  return { query, reason };
}

export function listRowsCharged(
  payload: unknown,
  field: string,
  reserved: number = MOZ_LIST_LIMIT,
): number {
  const body = resultBody(payload);
  const rows = body[field];
  const count = Array.isArray(rows) ? rows.length : 0;
  if (count <= 0) return 0;
  return Math.min(count, reserved);
}

function parseLinkingDomainRow(raw: unknown): MozLinkingDomainRow {
  const row = isRecord(raw) ? raw : {};
  const metrics = metricsOf(row);
  return {
    rootDomain: toMozString(metrics.root_domain),
    title: toMozString(metrics.title),
    domainAuthority: toMozNumber(metrics.domain_authority),
    spamScore: toMozNumber(metrics.spam_score),
    linkPropensity:
      toMozNumber(row.link_propensity) ?? toMozNumber(metrics.link_propensity),
    targetedPages: toMozNumber(row.targeted_pages),
    targetedNofollowPages: toMozNumber(row.targeted_nofollow_pages),
    targetedRedirectPages: toMozNumber(row.targeted_redirect_pages),
    targetedDeletedPages: toMozNumber(row.targeted_deleted_pages),
  };
}

export function parseLinkingDomains(payload: unknown): MozLinkingDomainList {
  const cached = readMozCachedView(payload, "linking_domains");
  if (isCachedMappedList<MozLinkingDomainList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.linking_domains;
  const rows = Array.isArray(raw) ? raw.map(parseLinkingDomainRow) : [];
  return { rows, suggestion: suggestionOf(payload) };
}

function parseLinkRow(raw: unknown): MozLinkRow {
  const row = isRecord(raw) ? raw : {};
  const source = isRecord(row.source_site_metrics)
    ? row.source_site_metrics
    : {};
  const target = isRecord(row.target_site_metrics)
    ? row.target_site_metrics
    : {};
  return {
    sourcePage: toMozString(source.page),
    sourceDomain: toMozString(source.root_domain),
    sourceTitle: toMozString(source.title),
    domainAuthority: toMozNumber(source.domain_authority),
    pageAuthority: toMozNumber(source.page_authority),
    spamScore: toMozNumber(source.spam_score),
    anchorText: typeof row.anchor_text === "string" ? row.anchor_text : null,
    targetPage: toMozString(target.page),
    dateFirstSeen: toMozString(row.date_first_seen),
    dateLastSeen: toMozString(row.date_last_seen),
    dateDisappeared: toMozString(row.date_disappeared),
    nofollow: toMozBool(row.nofollow),
    redirect: toMozBool(row.redirect),
    relCanonical: toMozBool(row.rel_canonical),
    viaRedirect: toMozBool(row.via_redirect),
    viaRelCanonical: toMozBool(row.via_rel_canonical),
  };
}

export function parseLinks(payload: unknown): MozLinkList {
  const cached = readMozCachedView(payload, "links");
  if (isCachedMappedList<MozLinkList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.links;
  const rows = Array.isArray(raw) ? raw.map(parseLinkRow) : [];
  return { rows, suggestion: suggestionOf(payload) };
}

function parseGainedRow(raw: unknown): MozGainedDomainRow {
  const row = isRecord(raw) ? raw : {};
  const metrics = metricsOf(row);
  return {
    rootDomain: toMozString(metrics.root_domain),
    title: toMozString(metrics.title),
    domainAuthority: toMozNumber(metrics.domain_authority),
    spamScore: toMozNumber(metrics.spam_score),
    targetedPages: toMozNumber(row.targeted_pages),
    dateGained: toMozString(row.date_gained),
  };
}

export function parseGainedDomains(payload: unknown): MozGainedList {
  const cached = readMozCachedView(payload, "gained");
  if (isCachedMappedList<MozGainedList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.gained_linking_domains;
  const rows = Array.isArray(raw) ? raw.map(parseGainedRow) : [];
  return { rows, suggestion: suggestionOf(payload) };
}

function parseLostRow(raw: unknown): MozLostDomainRow {
  const row = isRecord(raw) ? raw : {};
  const metrics = metricsOf(row);
  return {
    rootDomain: toMozString(metrics.root_domain),
    title: toMozString(metrics.title),
    domainAuthority: toMozNumber(metrics.domain_authority),
    spamScore: toMozNumber(metrics.spam_score),
    targetedPages: toMozNumber(row.targeted_pages),
    dateLost: toMozString(row.date_lost),
  };
}

export function parseLostDomains(payload: unknown): MozLostList {
  const cached = readMozCachedView(payload, "lost");
  if (isCachedMappedList<MozLostList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.lost_linking_domains;
  const rows = Array.isArray(raw) ? raw.map(parseLostRow) : [];
  return { rows, suggestion: suggestionOf(payload) };
}

export function parseAnchors(payload: unknown): MozAnchorList {
  const cached = readMozCachedView(payload, "anchors");
  if (isCachedMappedList<MozAnchorList>(cached)) return cached;
  const body = resultBody(payload);
  const raw = body.anchor_texts;
  const rows = Array.isArray(raw)
    ? raw.map((item) => {
        const row = isRecord(item) ? item : {};
        return {
          text: typeof row.text === "string" ? row.text : null,
          externalRootDomains: toMozNumber(row.external_root_domains),
          externalPages: toMozNumber(row.external_pages),
        };
      })
    : [];
  return { rows, suggestion: suggestionOf(payload) };
}
