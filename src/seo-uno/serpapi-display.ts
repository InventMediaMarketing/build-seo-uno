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

/** Hide the mocked / not-connected hint whenever live or cached rows exist. */
export function shouldShowSerpApiEmptyHint(
  result: Pick<SerpApiResult, "rows"> | undefined,
): boolean {
  return !result || result.rows.length === 0;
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
