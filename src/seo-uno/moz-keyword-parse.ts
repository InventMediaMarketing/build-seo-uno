/**
 * Map only fields Moz actually returns for keyword metrics, suggestions,
 * and stored SERP. Null stays null. Inbound forests and unrequested
 * suggestion strategies are never invented or shown.
 */
import {
  isCachedMappedList,
  isCachedRecord,
  readMozCachedView,
} from "@/seo-uno/moz-cached-view";
import { MOZ_METRICS_RESERVE, MOZ_SERP_RESERVE } from "@/seo-uno/moz";

export type MozIntentItem = {
  label: string | null;
  score: number | null;
};

export type MozKeywordMetrics = {
  volume: number | null;
  difficulty: number | null;
  organicCtr: number | null;
  priority: number | null;
  primaryIntents: string[];
  allIntents: MozIntentItem[];
  collectedAt: string | null;
  intentPresent: boolean;
};

export type MozSuggestionRow = {
  keyword: string | null;
  relevance: number | null;
};

export type MozSuggestionList = {
  rows: MozSuggestionRow[];
};

export type MozSerpRow = {
  type: string | null;
  rank: number | null;
  positionIndex: number | null;
  title: string | null;
  url: string | null;
  displayedPath: string | null;
  description: string | null;
  question: string | null;
  domainAuthority: number | null;
  pageAuthority: number | null;
  brandAuthority: number | null;
  rootDomain: string | null;
  sitelinkCount: number | null;
  hasSitelinks: boolean;
  relatedSearches: string[];
};

export type MozSerpView = {
  metrics: MozKeywordMetrics;
  collectedAt: string | null;
  rows: MozSerpRow[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toMozString(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value;
  return null;
}

function toMozNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function resultBody(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {};
  const result = isRecord(payload.result) ? payload.result : payload;
  return isRecord(result) ? result : {};
}

function intentFrom(raw: unknown): {
  primaryIntents: string[];
  allIntents: MozIntentItem[];
  present: boolean;
} {
  if (raw == null) {
    return { primaryIntents: [], allIntents: [], present: false };
  }
  if (!isRecord(raw)) {
    return { primaryIntents: [], allIntents: [], present: true };
  }
  const primaryIntents = Array.isArray(raw.primary_intents)
    ? raw.primary_intents.filter(
        (item): item is string =>
          typeof item === "string" && item.trim() !== "",
      )
    : [];
  const allIntents = Array.isArray(raw.all_intents)
    ? raw.all_intents.filter(isRecord).map((item) => ({
        label: toMozString(item.label),
        score: toMozNumber(item.score),
      }))
    : [];
  return { primaryIntents, allIntents, present: true };
}

function metricsFromObject(raw: unknown): MozKeywordMetrics {
  const rec = isRecord(raw) ? raw : {};
  const metadata = isRecord(rec.metadata) ? rec.metadata : {};
  const intent = intentFrom(rec.intent);
  return {
    volume: toMozNumber(rec.volume),
    difficulty: toMozNumber(rec.difficulty),
    organicCtr: toMozNumber(rec.organic_ctr),
    priority: toMozNumber(rec.priority),
    primaryIntents: intent.primaryIntents,
    allIntents: intent.allIntents,
    collectedAt:
      toMozString(metadata.collected_at) ?? toMozString(rec.collected_at),
    intentPresent: intent.present,
  };
}

function metricNullCount(metrics: MozKeywordMetrics): number {
  let n = 0;
  if (metrics.volume === null) n += 1;
  if (metrics.difficulty === null) n += 1;
  if (metrics.organicCtr === null) n += 1;
  if (metrics.priority === null) n += 1;
  if (!metrics.intentPresent) n += 1;
  return n;
}

export function metricsRowsCharged(
  payload: unknown,
  reserved = MOZ_METRICS_RESERVE,
): number {
  const metrics = parseKeywordMetrics(payload);
  const returned = reserved - metricNullCount(metrics);
  return Math.min(Math.max(returned, 0), reserved);
}

export function serpRowsCharged(
  payload: unknown,
  reserved = MOZ_SERP_RESERVE,
): number {
  const view = parseKeywordSerp(payload);
  return Math.min(
    Math.max(reserved - metricNullCount(view.metrics), 0),
    reserved,
  );
}

export function suggestionRowsCharged(
  payload: unknown,
  reserved: number,
): number {
  const list = parseKeywordSuggestions(payload);
  return Math.min(list.rows.length, reserved);
}

export function parseKeywordMetrics(payload: unknown): MozKeywordMetrics {
  const cached = readMozCachedView(payload, "kw_metrics");
  if (isCachedRecord<MozKeywordMetrics>(cached)) return cached;
  const body = resultBody(payload);
  const raw = isRecord(body.keyword_metrics) ? body.keyword_metrics : body;
  return metricsFromObject(raw);
}

export function parseKeywordSuggestions(payload: unknown): MozSuggestionList {
  const cached = readMozCachedView(payload, "kw_suggest");
  if (isCachedMappedList<MozSuggestionList>(cached)) return cached;
  const body = resultBody(payload);
  const rows = Array.isArray(body.suggestions)
    ? body.suggestions.filter(isRecord).map((row) => ({
        keyword: toMozString(row.keyword),
        relevance: toMozNumber(row.relevance),
      }))
    : [];
  return { rows };
}

function sitelinkInfo(row: Record<string, unknown>): {
  sitelinkCount: number | null;
  hasSitelinks: boolean;
} {
  if (Array.isArray(row.sitelinks)) {
    return {
      sitelinkCount: row.sitelinks.length,
      hasSitelinks: row.sitelinks.length > 0,
    };
  }
  if (Array.isArray(row.one_line_sitelinks)) {
    return {
      sitelinkCount: row.one_line_sitelinks.length,
      hasSitelinks: row.one_line_sitelinks.length > 0,
    };
  }
  const traits = Array.isArray(row.traits) ? row.traits : [];
  const hasSitelinks = traits.includes("sitelinks");
  return { sitelinkCount: null, hasSitelinks };
}

function relatedSearchesFrom(row: Record<string, unknown>): string[] {
  const raw = row.related_searches ?? row.relatedSearches;
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) =>
      typeof item === "string"
        ? item
        : isRecord(item)
          ? (toMozString(item.query) ??
            toMozString(item.keyword) ??
            toMozString(item.title))
          : null,
    )
    .filter((item): item is string => Boolean(item));
}

export function parseSerpRow(row: unknown): MozSerpRow {
  const rec = isRecord(row) ? row : {};
  const urlMetrics = isRecord(rec.url_metrics) ? rec.url_metrics : {};
  const links = sitelinkInfo(rec);
  return {
    type: toMozString(rec.type),
    rank: toMozNumber(rec.rank),
    positionIndex: toMozNumber(rec.position_index),
    title: toMozString(rec.title),
    url: toMozString(rec.url),
    displayedPath: toMozString(rec.displayed_path),
    description: toMozString(rec.description),
    question: toMozString(rec.question),
    domainAuthority: toMozNumber(urlMetrics.domain_authority),
    pageAuthority: toMozNumber(urlMetrics.page_authority),
    brandAuthority: toMozNumber(rec.brand_authority),
    rootDomain: toMozString(urlMetrics.root_domain),
    sitelinkCount: links.sitelinkCount,
    hasSitelinks: links.hasSitelinks,
    relatedSearches: relatedSearchesFrom(rec),
  };
}

export function parseKeywordSerp(payload: unknown): MozSerpView {
  const cached = readMozCachedView(payload, "kw_serp");
  if (isCachedRecord<MozSerpView>(cached) && Array.isArray(cached.rows)) {
    return cached;
  }
  const body = resultBody(payload);
  const serp = isRecord(body.serp) ? body.serp : body;
  const metadata = isRecord(serp.metadata) ? serp.metadata : {};
  const results = Array.isArray(serp.results) ? serp.results : [];
  return {
    metrics: metricsFromObject(isRecord(serp.metrics) ? serp.metrics : {}),
    collectedAt: toMozString(metadata.collected_at),
    rows: results.map(parseSerpRow),
  };
}

export function isProjectSerpRow(
  row: MozSerpRow,
  projectDomain: string | null | undefined,
): boolean {
  if (!projectDomain) return false;
  const expected = projectDomain
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "");
  if (!expected) return false;
  const roots: string[] = [];
  if (row.rootDomain) roots.push(row.rootDomain);
  if (row.url) {
    try {
      roots.push(new URL(row.url).hostname);
    } catch {
      // not a URL
    }
  }
  return roots.some((raw) => {
    const host = raw.toLowerCase().replace(/^www\./, "");
    return host === expected || host.endsWith(`.${expected}`);
  });
}

export function isSuggestionNotFound(error: unknown): boolean {
  if (!isRecord(error)) return false;
  const code = toMozString(error.code) ?? toMozString(error.name);
  const message = toMozString(error.message) ?? "";
  if (code === "NotFoundError") return true;
  return /not found/i.test(message);
}

export function officialMozErrorMessage(raw: string): string {
  const start = raw.indexOf("{");
  if (start < 0) return raw;
  try {
    const parsed: unknown = JSON.parse(raw.slice(start));
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "error" in parsed &&
      typeof parsed.error === "object" &&
      parsed.error !== null &&
      "message" in parsed.error &&
      typeof parsed.error.message === "string" &&
      parsed.error.message.trim()
    ) {
      return parsed.error.message;
    }
  } catch {
    return raw;
  }
  return raw;
}
