/**
 * View helpers for the Moz hub page. No React, no cloudflare:workers,
 * so cost labels, empty states, and source lines can be unit-tested.
 */

export const MOZ_NOT_ENOUGH_DATA = "Not enough data yet";

/** Official bucket edges from data.site.metrics.distributions.fetch docs. */
export const MOZ_DA_BUCKET_LABELS = [
  "1-10",
  "11-20",
  "21-30",
  "31-40",
  "41-50",
  "51-60",
  "61-70",
  "71-80",
  "81-90",
  "91-100",
] as const;

export const MOZ_POPULARITY_BUCKET_LABELS = [
  "0",
  "1-9",
  "10-99",
  "100-999",
  "1000-9999",
  "10000-99999",
  "100000-999999",
  "1000000-9999999",
  "10000000-99999999",
  "100000000+",
] as const;

export function mozPullButtonLabel(input: {
  title: string;
  rows: number;
  hasCache: boolean;
  refresh: boolean;
  upTo?: boolean;
}): string {
  const unit = input.rows === 1 ? "row" : "rows";
  const cost = input.upTo
    ? `up to ${input.rows} ${unit}`
    : `${input.rows} ${unit}`;
  if (input.refresh) {
    return `Refresh ${input.title} (${cost})`;
  }
  if (input.hasCache) {
    return `Show cached ${input.title} (0 rows)`;
  }
  return `Pull ${input.title} (${cost})`;
}

/** Blank, whitespace-only, or Moz's null-character empty anchor. */
export function formatMozAnchorText(text: string | null): string {
  if (text === null) return "(empty anchor)";
  const cleaned = text.replaceAll("\u0000", "").trim();
  if (cleaned === "") return "(empty anchor)";
  return cleaned;
}

/** Paid sections must not auto-pull on page load when there is no cache. */
export function shouldAutoPullMozSection(input: {
  isFree: boolean;
  hasCache: boolean;
}): boolean {
  if (input.isFree) return true;
  return false;
}

export function formatMozSpamScore(value: number | null): string {
  if (value === null) return "—";
  if (value === -1) return MOZ_NOT_ENOUGH_DATA;
  return String(value);
}

export function formatMozMetric(value: number | null): string {
  if (value === null) return "—";
  return String(value);
}

/** Official suggestion relevance is 0–1. Show two decimal places. */
export function formatMozRelevance(value: number | null): string {
  if (value === null) return "—";
  return value.toFixed(2);
}

export function formatMozTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const pick = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")} ${pick("hour")}:${pick("minute")}:${pick("second")} ${pick("dayPeriod")} ET`;
}

export function formatMozUnixSeconds(epoch: number | null): string {
  if (epoch === null || !Number.isFinite(epoch)) return "—";
  return formatMozTimestamp(new Date(epoch * 1000).toISOString());
}

export function mozSourceLine(input: {
  method: string;
  pulledAt: string | null;
  fromCache: boolean;
  rowsCharged: number;
}): string {
  const when = formatMozTimestamp(input.pulledAt);
  const pull = input.fromCache
    ? "cached, 0 rows"
    : `live, ${input.rowsCharged} ${input.rowsCharged === 1 ? "row" : "rows"}`;
  return `Source: Moz API ${input.method} · Provider: Moz · Pulled at: ${when} · ${pull}`;
}

export function distributionBucketLabel(
  measure: "domain_authority" | "spam_score" | "root_domains",
  index: number,
): string {
  const labels =
    measure === "domain_authority"
      ? MOZ_DA_BUCKET_LABELS
      : measure === "spam_score"
        ? MOZ_DA_BUCKET_LABELS
        : MOZ_POPULARITY_BUCKET_LABELS;
  return labels[index] ?? `Bucket ${index + 1}`;
}

/** In-app ledger plus the latest quota.lookup used/left, when we have it. */
export function mozLedgerAndQuotaLine(input: {
  rowsUsed: number;
  monthlyRowCap: number;
  rowsLeft: number;
  quotaUsed?: number | null;
  quotaAllotted?: number | null;
  quotaRemaining?: number | null;
}): string {
  const ledger = `In-app Moz row ledger: ${input.rowsUsed} used / ${input.monthlyRowCap} (${input.rowsLeft} left).`;
  if (
    typeof input.quotaUsed === "number" &&
    typeof input.quotaAllotted === "number" &&
    typeof input.quotaRemaining === "number"
  ) {
    return `${ledger} Moz quota: ${input.quotaUsed} used / ${input.quotaAllotted} (${input.quotaRemaining} left).`;
  }
  return `${ledger} Moz quota: not pulled yet.`;
}

export function vendorQuotaFromPage(
  data:
    | {
        dataQuota?: {
          quota?: {
            used?: number | null;
            allotted?: number | null;
            remaining?: number | null;
          };
        } | null;
      }
    | undefined,
) {
  const quota = data?.dataQuota?.quota;
  return {
    quotaUsed: quota?.used,
    quotaAllotted: quota?.allotted,
    quotaRemaining: quota?.remaining,
  };
}
