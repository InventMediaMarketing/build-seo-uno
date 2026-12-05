/**
 * Moz cache and ledger months use America/New_York so keys do not roll
 * at 7 PM ET on the last day of the month (UTC midnight). Older entries
 * were written with a UTC month; reads try ET first, then UTC, and never
 * re-pull just to rename a key. Writes use the ET month only.
 */

export const MOZ_CACHE_TIME_ZONE = "America/New_York";

export function cacheMonth(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: MOZ_CACHE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const year = parts.find((part) => part.type === "year")?.value ?? "";
  const month = parts.find((part) => part.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

export function mozCacheReadMonths(now: Date): string[] {
  const et = cacheMonth(now);
  const utc = now.toISOString().slice(0, 7);
  return utc === et ? [et] : [et, utc];
}

export function mozCacheKeyWithMonth(cacheKey: string, month: string): string {
  const parts = cacheKey.split(":");
  if (parts[0] !== "moz" || parts.length < 4) return cacheKey;
  return `moz:${month}:${parts[2]}:${parts.slice(3).join(":")}`;
}

export async function readMozCachedEntry<T extends { month: string }>(
  store: {
    get(key: string): Promise<T | null> | T | null;
  },
  keyForMonth: (month: string) => string,
  now: Date,
): Promise<T | null> {
  for (const month of mozCacheReadMonths(now)) {
    const entry = await store.get(keyForMonth(month));
    if (entry && entry.month === month) return entry;
  }
  return null;
}
