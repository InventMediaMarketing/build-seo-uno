import { isCachedRecord, readMozCachedView } from "@/seo-uno/moz-cached-view";
/**
 * Map only fields Moz actually returns for hub methods.
 * Null stays null. Spam −1 is preserved (the UI labels it, never as 0).
 */

export type MozSiteSuggestion = {
  query: string;
  reason: string | null;
} | null;

export type MozSiteMetrics = {
  domainAuthority: number | null;
  pageAuthority: number | null;
  spamScore: number | null;
  linkPropensity: number | null;
  rootDomain: string | null;
  title: string | null;
  lastCrawled: string | null;
  httpCode: number | null;
  linkingDomains: number | null;
  indirectLinkingDomains: number | null;
  nofollowLinkingDomains: number | null;
  lostLinkingDomains: number | null;
  linkingPages: number | null;
  externalLinkingPages: number | null;
  externalNofollowPages: number | null;
  externalRedirectPages: number | null;
  deletedLinkingPages: number | null;
  externalIndirectPages: number | null;
  outboundDomains: number | null;
  outboundNofollowDomains: number | null;
  outboundPages: number | null;
  outboundNofollowPages: number | null;
  pagesCrawledOnThisDomain: number | null;
  suggestion: MozSiteSuggestion;
};

export type MozDistributionSeries = {
  field: string;
  label: string;
  measure: "domain_authority" | "spam_score" | "root_domains";
  values: Array<number | null>;
};

export type MozDistributions = {
  series: MozDistributionSeries[];
  nofollowSeries: MozDistributionSeries[];
  suggestion: MozSiteSuggestion;
};

export type MozHistoryPoint = {
  date: string;
  value: number;
};

export type MozHistorySeries = {
  metricName: string;
  label: string;
  points: MozHistoryPoint[];
};

export type MozHistories = {
  series: MozHistorySeries[];
  suggestion: MozSiteSuggestion;
};

export type MozBrandAuthority = {
  brandAuthorityScore: number | null;
  suggestion: MozSiteSuggestion;
};

export type MozQuotaSlice = {
  path: string;
  allotted: number | null;
  used: number | null;
  remaining: number | null;
  overage: boolean | null;
  reset: string | null;
  periodStart: number | null;
  periodReset: number | null;
};

export type MozIndexFreshness = {
  indexId: string | null;
};

export const MOZ_HISTORY_SERIES = [
  {
    metricName: "domain_authority",
    label: "Domain Authority",
  },
  {
    metricName: "page_authority",
    label: "Page Authority",
  },
  {
    metricName: "root_domains_to_root_domain",
    label: "Linking domains",
  },
  {
    metricName: "external_pages_to_root_domain",
    label: "External linking pages",
  },
] as const;

export const MOZ_DISTRIBUTION_SERIES: Array<{
  field: string;
  label: string;
  measure: MozDistributionSeries["measure"];
  nofollow: boolean;
}> = [
  {
    field: "root_domains_to_root_domain_by_domain_authority",
    label: "Linking domains by source DA",
    measure: "domain_authority",
    nofollow: false,
  },
  {
    field: "root_domains_to_root_domain_by_spam_score",
    label: "Linking domains by source spam score",
    measure: "spam_score",
    nofollow: false,
  },
  {
    field: "root_domains_to_root_domain_by_root_domains",
    label: "Linking domains by source popularity",
    measure: "root_domains",
    nofollow: false,
  },
  {
    field: "nofollow_root_domains_to_root_domain_by_domain_authority",
    label: "Nofollow linking domains by source DA",
    measure: "domain_authority",
    nofollow: true,
  },
  {
    field: "nofollow_root_domains_to_root_domain_by_spam_score",
    label: "Nofollow linking domains by source spam score",
    measure: "spam_score",
    nofollow: true,
  },
  {
    field: "nofollow_root_domains_to_root_domain_by_root_domains",
    label: "Nofollow linking domains by source popularity",
    measure: "root_domains",
    nofollow: true,
  },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function toMozNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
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

export function parseSiteQuerySuggestion(payload: unknown): MozSiteSuggestion {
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

export function parseSiteMetrics(payload: unknown): MozSiteMetrics {
  const cached = readMozCachedView(payload, "site");
  if (isCachedRecord<MozSiteMetrics>(cached)) return cached;
  const body = resultBody(payload);
  const metrics = isRecord(body.site_metrics) ? body.site_metrics : body;
  return {
    domainAuthority:
      toMozNumber(metrics.domain_authority) ??
      toMozNumber(metrics.domain_authority_score),
    pageAuthority:
      toMozNumber(metrics.page_authority) ??
      toMozNumber(metrics.page_authority_score),
    spamScore:
      toMozNumber(metrics.spam_score) ?? toMozNumber(metrics.spam_score_score),
    linkPropensity: toMozNumber(metrics.link_propensity),
    rootDomain: toMozString(metrics.root_domain),
    title: toMozString(metrics.title),
    lastCrawled: toMozString(metrics.last_crawled),
    httpCode: toMozNumber(metrics.http_code),
    linkingDomains: toMozNumber(metrics.root_domains_to_root_domain),
    indirectLinkingDomains: toMozNumber(
      metrics.indirect_root_domains_to_root_domain,
    ),
    nofollowLinkingDomains: toMozNumber(
      metrics.nofollow_root_domains_to_root_domain,
    ),
    lostLinkingDomains: toMozNumber(
      metrics.deleted_root_domains_to_root_domain,
    ),
    linkingPages: toMozNumber(metrics.pages_to_root_domain),
    externalLinkingPages: toMozNumber(metrics.external_pages_to_root_domain),
    externalNofollowPages: toMozNumber(
      metrics.external_nofollow_pages_to_root_domain,
    ),
    externalRedirectPages: toMozNumber(
      metrics.external_redirect_pages_to_root_domain,
    ),
    deletedLinkingPages: toMozNumber(metrics.deleted_pages_to_root_domain),
    externalIndirectPages: toMozNumber(
      metrics.external_indirect_pages_to_root_domain,
    ),
    outboundDomains: toMozNumber(metrics.root_domains_from_root_domain),
    outboundNofollowDomains: toMozNumber(
      metrics.nofollow_root_domains_from_root_domain,
    ),
    outboundPages: toMozNumber(metrics.pages_from_root_domain),
    outboundNofollowPages: toMozNumber(metrics.nofollow_pages_from_root_domain),
    pagesCrawledOnThisDomain: toMozNumber(
      metrics.pages_crawled_from_root_domain,
    ),
    suggestion: parseSiteQuerySuggestion(payload),
  };
}

function parseSeriesValues(value: unknown): Array<number | null> {
  if (!Array.isArray(value)) return [];
  return value.map((item) => toMozNumber(item));
}

export function parseDistributions(payload: unknown): MozDistributions {
  const cached = readMozCachedView(payload, "distributions");
  if (isCachedRecord<MozDistributions>(cached) && Array.isArray(cached.series))
    return cached;
  const body = resultBody(payload);
  const raw = isRecord(body.site_metrics_distributions)
    ? body.site_metrics_distributions
    : body;
  const series: MozDistributionSeries[] = [];
  const nofollowSeries: MozDistributionSeries[] = [];
  for (const spec of MOZ_DISTRIBUTION_SERIES) {
    const values = parseSeriesValues(raw[spec.field]);
    if (values.length === 0) continue;
    const item = {
      field: spec.field,
      label: spec.label,
      measure: spec.measure,
      values,
    };
    if (spec.nofollow) nofollowSeries.push(item);
    else series.push(item);
  }
  return {
    series,
    nofollowSeries,
    suggestion: parseSiteQuerySuggestion(payload),
  };
}

export function parseHistories(payload: unknown): MozHistories {
  const cached = readMozCachedView(payload, "history");
  if (isCachedRecord<MozHistories>(cached) && Array.isArray(cached.series))
    return cached;
  const body = resultBody(payload);
  const raw = isRecord(body.site_metrics_histories)
    ? body.site_metrics_histories
    : body;
  const monthly = Array.isArray(raw.monthly_history_values)
    ? raw.monthly_history_values
    : [];
  const byName = new Map<string, MozHistoryPoint[]>();
  for (const item of monthly) {
    if (!isRecord(item)) continue;
    const name = toMozString(item.metric_name);
    if (!name) continue;
    const points: MozHistoryPoint[] = [];
    const values = Array.isArray(item.metric_values) ? item.metric_values : [];
    for (const point of values) {
      if (!isRecord(point)) continue;
      const date = toMozString(point.date);
      const value = toMozNumber(point.value);
      if (!date || value === null) continue;
      points.push({ date, value });
    }
    byName.set(name, points);
  }
  return {
    series: MOZ_HISTORY_SERIES.map((spec) => ({
      metricName: spec.metricName,
      label: spec.label,
      points: byName.get(spec.metricName) ?? [],
    })),
    suggestion: parseSiteQuerySuggestion(payload),
  };
}

export function historyRowsCharged(payload: unknown): number {
  const body = resultBody(payload);
  const raw = isRecord(body.site_metrics_histories)
    ? body.site_metrics_histories
    : {};
  let count = 0;
  for (const key of [
    "monthly_history_values",
    "monthly_history_deltas",
    "daily_history_values",
    "daily_history_deltas",
  ]) {
    const arr = raw[key];
    if (Array.isArray(arr)) count += arr.length;
  }
  return count;
}

export function parseBrandAuthority(payload: unknown): MozBrandAuthority {
  const cached = readMozCachedView(payload, "brand");
  if (isCachedRecord<MozBrandAuthority>(cached)) return cached;
  const body = resultBody(payload);
  const metrics = isRecord(body.site_metrics) ? body.site_metrics : body;
  return {
    brandAuthorityScore: toMozNumber(metrics.brand_authority_score),
    suggestion: parseSiteQuerySuggestion(payload),
  };
}

export function parseQuota(
  payload: unknown,
  fallbackPath: string,
): MozQuotaSlice {
  const body = resultBody(payload);
  const quota = isRecord(body.quota) ? body.quota : body;
  const allotted = toMozNumber(quota.allotted);
  const used = toMozNumber(quota.used);
  const remaining =
    allotted !== null && used !== null ? Math.max(0, allotted - used) : null;
  const overage = typeof quota.overage === "boolean" ? quota.overage : null;
  return {
    path: toMozString(quota.path) ?? fallbackPath,
    allotted,
    used,
    remaining,
    overage,
    reset: toMozString(quota.reset),
    periodStart: toMozNumber(quota.period_start),
    periodReset: toMozNumber(quota.period_reset),
  };
}

export function parseIndexFreshness(payload: unknown): MozIndexFreshness {
  const body = resultBody(payload);
  return { indexId: toMozString(body.index_id) };
}
