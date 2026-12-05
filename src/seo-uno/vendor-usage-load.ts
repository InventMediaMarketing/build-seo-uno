/**
 * Load vendor usage gauges from D1/KV and env caps only. No Moz,
 * SerpApi, or DataForSEO HTTP client is used here.
 */
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import {
  capKvKey,
  readDataforseoDailySpend,
  type DataforseoDailyCapStore,
} from "@/seo-uno/dataforseo-daily-cap";
import { isQuotaStore } from "@/seo-uno/moz-d1";
import {
  cacheMonth,
  parseMonthlyRowCap,
  type MozCacheStore,
} from "@/seo-uno/moz";
import { loadVendorQuota } from "@/seo-uno/moz-quota-load";
import { mozStore } from "@/seo-uno/moz-store";
import {
  parseMonthlySearchCap,
  utcMonth,
  usageKey,
  type SerpApiKvStore,
} from "@/seo-uno/serpapi";
import {
  buildDataforseoUsage,
  buildMozUsage,
  buildSerpApiUsage,
  parseStoredUsageCount,
  type StoredMozVendorQuota,
  type VendorUsageView,
} from "@/seo-uno/vendor-usage";

export type VendorUsageStores = {
  now?: Date;
  mozStore?: MozCacheStore | null;
  mozCapRaw?: string | undefined;
  serpStore?: {
    get(key: string): Promise<string | null> | string | null;
  } | null;
  serpCapRaw?: string | undefined;
  dataforseoStore?: DataforseoDailyCapStore | null;
  dataforseoCapRaw?: string | undefined;
};

function isKvStore(value: unknown): value is SerpApiKvStore {
  if (typeof value !== "object" || value === null) return false;
  if (!("get" in value) || !("put" in value)) return false;
  return typeof value.get === "function" && typeof value.put === "function";
}

async function readSerpUsed(
  store: VendorUsageStores["serpStore"],
  month: string,
): Promise<{
  used: number | null;
  storeAvailable: boolean;
  asOf: string | null;
}> {
  if (!store) return { used: null, storeAvailable: false, asOf: null };
  const raw = await Promise.resolve(store.get(usageKey(month)));
  const parsed = parseStoredUsageCount(raw);
  if (!parsed.present) {
    return { used: null, storeAvailable: true, asOf: null };
  }
  return { used: parsed.used, storeAvailable: true, asOf: parsed.asOf };
}

async function readDataforseoDisplaySpend(
  store: DataforseoDailyCapStore | null | undefined,
  date: string,
): Promise<{ used: number | null; asOf: string | null }> {
  if (!store) return { used: null, asOf: null };
  const raw = await store.get(capKvKey(date));
  const text = typeof raw === "string" ? raw : raw == null ? null : String(raw);
  const parsed = parseStoredUsageCount(text, { money: true });
  if (!parsed.present) return { used: null, asOf: null };
  return { used: parsed.used, asOf: parsed.asOf };
}

async function storedMozVendorQuota(
  store: MozCacheStore,
): Promise<StoredMozVendorQuota | null> {
  if (!isQuotaStore(store)) return null;
  const stored = await loadVendorQuota({ store });
  const quota = stored.dataQuota?.quota;
  if (!quota) return null;
  return {
    used: quota.used,
    allotted: quota.allotted,
    remaining: quota.remaining,
    asOf: stored.dataQuota?.pulledAt ?? null,
    source: "stored Moz quota.lookup",
  };
}

export async function loadVendorUsage(
  stores: VendorUsageStores = {},
): Promise<VendorUsageView> {
  const now = stores.now ?? new Date();
  const mozMonth = cacheMonth(now);
  const serpMonth = utcMonth(now);
  const mozStoreAvailable = Boolean(stores.mozStore);
  const mozUsed = stores.mozStore
    ? await stores.mozStore.monthRowsUsed(mozMonth)
    : null;
  const vendorQuota = stores.mozStore
    ? await storedMozVendorQuota(stores.mozStore)
    : null;
  const serp = await readSerpUsed(stores.serpStore, serpMonth);
  const dfs = await readDataforseoDailySpend({
    store: stores.dataforseoStore === undefined ? null : stores.dataforseoStore,
    readEnv: async () => stores.dataforseoCapRaw,
    now: () => now,
  });
  // Display must not invent 0 when the daily-spend key is missing. Cap
  // enforcement in readDataforseoDailySpend may still treat a missing key
  // as 0 spend; that path is left unchanged.
  const dfsDisplay = dfs.storeAvailable
    ? await readDataforseoDisplaySpend(stores.dataforseoStore, dfs.date)
    : { used: null, asOf: null };
  // If the caller omitted a DFS store on purpose (tests), do not fall through
  // to the Worker KV default. Production uses loadVendorUsageFromEnv instead.
  return {
    moz: buildMozUsage({
      month: mozMonth,
      cap: parseMonthlyRowCap(stores.mozCapRaw),
      used: mozUsed,
      storeAvailable: mozStoreAvailable,
      vendorQuota,
    }),
    serpapi: buildSerpApiUsage({
      month: serpMonth,
      cap: parseMonthlySearchCap(stores.serpCapRaw),
      used: serp.used,
      storeAvailable: serp.storeAvailable,
      asOf: serp.asOf,
    }),
    dataforseo: buildDataforseoUsage({
      date: dfs.date,
      cap: dfs.capUsd,
      used: dfsDisplay.used,
      storeAvailable: dfs.storeAvailable,
      asOf: dfsDisplay.asOf,
    }),
  };
}

export async function loadVendorUsageFromEnv(
  now: Date = new Date(),
): Promise<VendorUsageView> {
  const workers = await getWorkersEnv();
  const kv = isKvStore(workers?.KV) ? workers.KV : null;
  const [mozCapRaw, serpCapRaw, dataforseoCapRaw, store] = await Promise.all([
    getOptionalEnvValue("MOZ_MONTHLY_ROW_CAP"),
    getOptionalEnvValue("SERPAPI_MONTHLY_CAP"),
    getOptionalEnvValue("DATAFORSEO_DAILY_CAP_USD"),
    mozStore(),
  ]);
  const asyncKv = kv
    ? {
        get: async (key: string) => Promise.resolve(await kv.get(key)),
        put: async (key: string, value: string) => {
          await kv.put(key, value);
        },
      }
    : null;
  return loadVendorUsage({
    now,
    mozStore: store,
    mozCapRaw,
    serpStore: asyncKv,
    serpCapRaw,
    dataforseoStore: asyncKv,
    dataforseoCapRaw,
  });
}
