import type { MozCacheEntry, MozCacheStore } from "@/seo-uno/moz";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function mozUsageKey(month: string): string {
  return `moz:usage:${month}`;
}

export type MozKvBinding = {
  get(key: string): Promise<string | null> | string | null;
  put(key: string, value: string): Promise<void> | void;
};

function parseCacheEntry(value: unknown): MozCacheEntry | null {
  if (!isRecord(value)) return null;
  if (typeof value.key !== "string" || typeof value.month !== "string") {
    return null;
  }
  if (
    typeof value.pulledAt !== "string" ||
    typeof value.rowsCharged !== "number"
  ) {
    return null;
  }
  return {
    key: value.key,
    month: value.month,
    pulledAt: value.pulledAt,
    rowsCharged: value.rowsCharged,
    payload: value.payload,
  };
}

/** Production KV-backed cache and monthly row counter. */
export function createKvMozStore(kv: MozKvBinding): MozCacheStore {
  return {
    async get(key) {
      const raw = await kv.get(key);
      if (!raw) return null;
      try {
        return parseCacheEntry(JSON.parse(raw));
      } catch {
        return null;
      }
    },
    async set(entry) {
      await kv.put(entry.key, JSON.stringify(entry));
      if (entry.rowsCharged > 0) {
        const used = await this.monthRowsUsed(entry.month);
        await kv.put(
          mozUsageKey(entry.month),
          String(used + entry.rowsCharged),
        );
      }
    },
    async monthRowsUsed(month) {
      const raw = await kv.get(mozUsageKey(month));
      if (!raw?.trim()) return 0;
      const n = Number(raw);
      return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
    },
  };
}
