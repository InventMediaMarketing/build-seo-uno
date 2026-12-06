/**
 * D1-backed Moz cache and ledger. Production KV was not writable from the
 * box (401), so paid results never landed in the app. D1 can be written
 * with wrangler and from the Worker.
 */
import type { MozCacheEntry, MozCacheStore } from "@/seo-uno/moz";

export type MozCacheSource = "app" | "box-pulled";
type StoredEntry = MozCacheEntry & { source?: MozCacheSource };

export type MozD1Binding = {
  prepare: (query: string) => {
    bind: (...args: unknown[]) => {
      first: <T = Record<string, unknown>>() => Promise<T | null>;
      run: () => Promise<unknown>;
      all: <T = Record<string, unknown>>() => Promise<{ results: T[] }>;
    };
  };
};

export function isD1Binding(value: unknown): value is MozD1Binding {
  if (typeof value !== "object" || value === null) return false;
  if (!("prepare" in value)) return false;
  return typeof value.prepare === "function";
}

type CacheRow = {
  cache_key: string;
  month: string;
  pulled_at: string;
  rows_charged: number;
  payload_json: string;
  source: string;
};

function parseEntry(row: CacheRow | null): MozCacheEntry | null {
  if (!row) return null;
  try {
    return {
      key: row.cache_key,
      month: row.month,
      pulledAt: row.pulled_at,
      rowsCharged: row.rows_charged,
      payload: JSON.parse(row.payload_json),
    };
  } catch {
    return null;
  }
}

function kindAndTarget(key: string): { kind: string; target: string } {
  // moz:{month}:{kind}:{target} — kind has no colons; target may.
  const parts = key.split(":");
  if (parts.length >= 4 && parts[0] === "moz") {
    return { kind: parts[2] ?? "", target: parts.slice(3).join(":") };
  }
  return { kind: "", target: "" };
}

export type MozQuotaRecord = {
  path: string;
  pulledAt: string;
  quota: unknown;
};

export function createD1MozStore(db: MozD1Binding): MozCacheStore & {
  getQuota(path: string): Promise<MozQuotaRecord | null>;
  setQuota(record: MozQuotaRecord): Promise<void>;
} {
  return {
    async get(key) {
      const row = await db
        .prepare(
          "SELECT cache_key, month, pulled_at, rows_charged, payload_json, source FROM moz_cache WHERE cache_key = ?",
        )
        .bind(key)
        .first<CacheRow>();
      return parseEntry(row);
    },
    async set(entry: StoredEntry) {
      const source = entry.source === "box-pulled" ? "box-pulled" : "app";
      await db
        .prepare(
          `INSERT INTO moz_cache (cache_key, month, pulled_at, rows_charged, payload_json, source)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(cache_key) DO UPDATE SET
             month = excluded.month,
             pulled_at = excluded.pulled_at,
             rows_charged = excluded.rows_charged,
             payload_json = excluded.payload_json,
             source = excluded.source`,
        )
        .bind(
          entry.key,
          entry.month,
          entry.pulledAt,
          entry.rowsCharged,
          JSON.stringify(entry.payload),
          source,
        )
        .run();
      if (entry.rowsCharged > 0) {
        const { kind, target } = kindAndTarget(entry.key);
        await db
          .prepare(
            `INSERT INTO moz_ledger (id, month, pulled_at, rows_charged, kind, target, source, cache_key)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(
            crypto.randomUUID(),
            entry.month,
            entry.pulledAt,
            entry.rowsCharged,
            kind,
            target,
            source,
            entry.key,
          )
          .run();
      }
    },
    async monthRowsUsed(month) {
      const row = await db
        .prepare(
          "SELECT COALESCE(SUM(rows_charged), 0) AS used FROM moz_ledger WHERE month = ?",
        )
        .bind(month)
        .first<{ used: number }>();
      const used = Number(row?.used ?? 0);
      return Number.isFinite(used) && used >= 0 ? Math.floor(used) : 0;
    },
    async getQuota(path) {
      const row = await db
        .prepare(
          "SELECT path, pulled_at, payload_json FROM moz_quota WHERE path = ?",
        )
        .bind(path)
        .first<{ path: string; pulled_at: string; payload_json: string }>();
      if (!row) return null;
      try {
        return {
          path: row.path,
          pulledAt: row.pulled_at,
          quota: JSON.parse(row.payload_json),
        };
      } catch {
        return null;
      }
    },
    async setQuota(record) {
      await db
        .prepare(
          `INSERT INTO moz_quota (path, pulled_at, payload_json)
           VALUES (?, ?, ?)
           ON CONFLICT(path) DO UPDATE SET
             pulled_at = excluded.pulled_at,
             payload_json = excluded.payload_json`,
        )
        .bind(record.path, record.pulledAt, JSON.stringify(record.quota))
        .run();
    },
  };
}

export function isQuotaStore(
  store: MozCacheStore | null,
): store is MozCacheStore & {
  getQuota(path: string): Promise<MozQuotaRecord | null>;
  setQuota(record: MozQuotaRecord): Promise<void>;
} {
  if (!store) return false;
  return (
    "getQuota" in store &&
    "setQuota" in store &&
    typeof store.getQuota === "function" &&
    typeof store.setQuota === "function"
  );
}
