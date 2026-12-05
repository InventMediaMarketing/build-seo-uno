/**
 * View helpers for the Live SERP check page. Kept free of React and
 * cloudflare:workers so unit tests can cover usage, empty-state copy, and
 * organic row formatting without importing the route.
 */
import type { OrganicRow, SerpApiResult } from "@/seo-uno/serpapi";

export type SerpApiUsage = {
  searchesUsed: number;
  searchesLeft: number;
  monthlyCap: number;
};

/** Prefer the latest run's counter so the status panel does not stay at 0. */
export function serpApiUsageView(
  status: SerpApiUsage | undefined,
  result: SerpApiUsage | undefined,
): SerpApiUsage | undefined {
  return result ?? status;
}

/** Hide the empty-state hint whenever live or cached rows exist. */
export function shouldShowSerpApiEmptyHint(
  result: Pick<SerpApiResult, "rows"> | undefined,
): boolean {
  return !result || result.rows.length === 0;
}

const HEADER_LIVE =
  "Live SerpApi searches when the flag is on and SERPAPI_API_KEY is set. Hard monthly cap (SERPAPI_MONTHLY_CAP, default 250). 24h cache by engine, query and location does not count against the cap. Every row shows source, provider and pulled_at. Metrics are never invented.";
const HEADER_OFF =
  "Competitor rankings and SERP features (AI Overviews, People Also Ask, featured snippets, local pack) plus Google Shopping, Amazon, Walmart and eBay results. Flagged off and mocked until SERPAPI_API_KEY is set. Hard monthly cap (SERPAPI_MONTHLY_CAP, default 250). 24h cache by engine, query and location does not count against the cap. Every row shows source, provider and pulled_at. Metrics are never invented.";

/** Header blurb: live wording when connected; flagged-off wording only when off. */
export function serpApiHeaderCopy(connected: boolean): string {
  return connected ? HEADER_LIVE : HEADER_OFF;
}

const FORM_LIVE =
  "This form is live. A check calls SerpApi and counts against the monthly cap unless it is a 24h cache hit. Rankings and features are never invented.";
const FORM_OFF =
  "The form stays disabled while the flag is off or the key is missing. This page does not make live SerpApi calls in the mocked state, and it does not invent rankings or features.";

export function serpApiFormHint(connected: boolean): string {
  return connected ? FORM_LIVE : FORM_OFF;
}

const EMPTY_OFF =
  "Mocked / not-connected: no rows. A live or cached result will list competitor rankings, SERP features, and shopping engine rows, each with source, provider and pulled_at.";
const EMPTY_LIVE =
  "No rows yet. A live or cached result will list competitor rankings, SERP features, and shopping engine rows, each with source, provider and pulled_at.";

/** Flagged-off empty copy only when not connected; live wording when connected. */
export function serpApiEmptyHintCopy(
  connected: boolean,
  result: Pick<SerpApiResult, "rows"> | undefined,
): string | null {
  if (!shouldShowSerpApiEmptyHint(result)) return null;
  return connected ? EMPTY_LIVE : EMPTY_OFF;
}

export function displayUrlForSerpLink(
  link: string | null,
  displayedLink: string | null,
): string | null {
  if (displayedLink?.trim()) return displayedLink.trim();
  if (!link) return null;
  try {
    const url = new URL(link);
    const path = url.pathname === "/" ? "" : url.pathname;
    return `${url.hostname}${path}`;
  } catch {
    return link;
  }
}

export function formatOrganicRow(row: OrganicRow): {
  rankLabel: string;
  title: string;
  href: string | null;
  displayUrl: string | null;
} {
  return {
    rankLabel: row.position === null ? "" : `#${row.position}`,
    title: row.title ?? "",
    href: row.link,
    displayUrl: displayUrlForSerpLink(row.link, row.displayedLink),
  };
}
