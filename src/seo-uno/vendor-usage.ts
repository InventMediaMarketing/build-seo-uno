/**
 * In-app usage gauges for Moz, SerpApi, and DataForSEO. Views are built
 * only from values already in the ledger, KV counter, or cache. Missing
 * figures stay unknown; this module never invents a number or calls a
 * vendor client.
 */

export type UsageUnit = "rows" | "searches" | "usd";

export type VendorUsageMeter = {
  provider: string;
  source: string;
  unit: UsageUnit;
  periodLabel: string;
  used: number | null;
  cap: number | null;
  left: number | null;
  asOf: string | null;
  storeAvailable: boolean;
};

export type StoredMozVendorQuota = {
  used: number | null;
  allotted: number | null;
  remaining: number | null;
  asOf: string | null;
  source: string;
};

export type VendorUsageView = {
  moz: VendorUsageMeter & { vendorQuota: StoredMozVendorQuota | null };
  serpapi: VendorUsageMeter;
  dataforseo: VendorUsageMeter;
};

export function parseStoredUsageCount(
  raw: string | null,
  options?: { money?: boolean },
): {
  present: boolean;
  used: number | null;
  asOf: string | null;
} {
  if (raw == null || !raw.trim()) {
    return { present: false, used: null, asOf: null };
  }
  const money = Boolean(options?.money);
  const toCount = (value: number): number =>
    money ? value : Math.floor(value);
  const trimmed = raw.trim();
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const n = Number(trimmed);
    if (Number.isFinite(n) && n >= 0) {
      return { present: true, used: toCount(n), asOf: null };
    }
  }
  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (typeof parsed === "number" && Number.isFinite(parsed) && parsed >= 0) {
      return { present: true, used: toCount(parsed), asOf: null };
    }
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      !Array.isArray(parsed)
    ) {
      const record: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(parsed)) record[key] = value;
      const rawUsed =
        record.used ?? record.searchesUsed ?? record.value ?? record.spentUsd;
      const asOf =
        typeof record.asOf === "string" && record.asOf
          ? record.asOf
          : typeof record.pulledAt === "string" && record.pulledAt
            ? record.pulledAt
            : null;
      if (
        typeof rawUsed === "number" &&
        Number.isFinite(rawUsed) &&
        rawUsed >= 0
      ) {
        return { present: true, used: toCount(rawUsed), asOf };
      }
      if (typeof rawUsed === "string" && rawUsed.trim() !== "") {
        const n = Number(rawUsed);
        if (Number.isFinite(n) && n >= 0) {
          return { present: true, used: toCount(n), asOf };
        }
      }
    }
  } catch {
    // unreadable but present
  }
  return { present: true, used: null, asOf: null };
}

export function usageLeft(
  used: number | null,
  cap: number | null,
): number | null {
  if (used === null || cap === null) return null;
  return Math.max(0, cap - used);
}

export function usagePercent(
  used: number | null,
  cap: number | null,
): number | null {
  if (used === null || cap === null || cap <= 0) return null;
  return Math.min(100, Math.max(0, (used / cap) * 100));
}

export function formatUsageAmount(
  value: number | null,
  unit: UsageUnit,
): string {
  if (value === null) return "—";
  if (unit === "usd") {
    const digits = value !== 0 && Math.abs(value) < 0.01 ? 4 : 2;
    return `$${value.toFixed(digits)}`;
  }
  return String(value);
}

export function vendorUsageSummary(meter: VendorUsageMeter): string {
  const used = formatUsageAmount(meter.used, meter.unit);
  const cap = formatUsageAmount(meter.cap, meter.unit);
  const left = formatUsageAmount(meter.left, meter.unit);
  const noun =
    meter.unit === "usd"
      ? "spent"
      : meter.unit === "searches"
        ? "used"
        : "used";
  return `${used} ${noun} / ${cap} cap (${left} left)`;
}

export function vendorUsageAsOfLine(meter: VendorUsageMeter): string {
  const parts = [`Source: ${meter.source}`, `Provider: ${meter.provider}`];
  if (meter.asOf) parts.push(`As of: ${meter.asOf}`);
  return parts.join(" · ");
}

export function monthPeriodLabel(month: string, zoneNote: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1));
  const name = new Intl.DateTimeFormat("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
  return `${name} (${zoneNote})`;
}

export function buildMozUsage(input: {
  month: string;
  cap: number;
  used: number | null;
  storeAvailable: boolean;
  asOf?: string | null;
  vendorQuota?: StoredMozVendorQuota | null;
}): VendorUsageView["moz"] {
  const used = input.storeAvailable ? input.used : null;
  return {
    provider: "Moz",
    source: "in-app Moz ledger",
    unit: "rows",
    periodLabel: monthPeriodLabel(input.month, "America/New_York"),
    used,
    cap: input.cap,
    left: usageLeft(used, input.cap),
    asOf: input.asOf ?? null,
    storeAvailable: input.storeAvailable,
    vendorQuota: input.vendorQuota ?? null,
  };
}

export function buildSerpApiUsage(input: {
  month: string;
  cap: number;
  used: number | null;
  storeAvailable: boolean;
  asOf?: string | null;
}): VendorUsageMeter {
  const used = input.storeAvailable ? input.used : null;
  return {
    provider: "SerpApi",
    source: "in-app SerpApi search counter",
    unit: "searches",
    periodLabel: monthPeriodLabel(input.month, "UTC month"),
    used,
    cap: input.cap,
    left: usageLeft(used, input.cap),
    asOf: input.asOf ?? null,
    storeAvailable: input.storeAvailable,
  };
}

export function buildDataforseoUsage(input: {
  date: string;
  cap: number | null;
  used: number | null;
  storeAvailable: boolean;
  asOf?: string | null;
}): VendorUsageMeter {
  const used = input.storeAvailable ? input.used : null;
  return {
    provider: "DataForSEO",
    source: "in-app DataForSEO daily spend counter",
    unit: "usd",
    periodLabel: `${input.date} (UTC day)`,
    used,
    cap: input.cap,
    left: usageLeft(used, input.cap),
    asOf: input.asOf ?? null,
    storeAvailable: input.storeAvailable,
  };
}
