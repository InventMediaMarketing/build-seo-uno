/**
 * Read the last stored Moz quota.lookup from D1/cache. This never calls
 * the Moz API. A missing row stays unknown.
 */
import { isQuotaStore } from "@/seo-uno/moz-d1";
import {
  MOZ_QUOTA_PATH_DATA,
  MOZ_QUOTA_PATH_MOZSCAPE,
  type MozCacheStore,
} from "@/seo-uno/moz";
import { parseQuota, type MozQuotaSlice } from "@/seo-uno/moz-parse";

export type StoredMozQuotaView = {
  pulledAt: string;
  rowsCharged: 0;
  quota: MozQuotaSlice;
};

export type VendorQuotaView = {
  dataQuota: StoredMozQuotaView | null;
  mozscapeQuota: StoredMozQuotaView | null;
  quotaError: string | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

/** Accept a previously parsed slice or a raw quota.lookup payload. */
export function storedMozQuotaSlice(
  value: unknown,
  fallbackPath: string,
): MozQuotaSlice | null {
  if (!isRecord(value)) return null;
  if ("periodStart" in value || "periodReset" in value) {
    const allotted = toNumber(value.allotted);
    const used = toNumber(value.used);
    const remaining = toNumber(value.remaining);
    return {
      path: typeof value.path === "string" ? value.path : fallbackPath,
      allotted,
      used,
      remaining:
        remaining !== null
          ? remaining
          : allotted !== null && used !== null
            ? Math.max(0, allotted - used)
            : null,
      overage: typeof value.overage === "boolean" ? value.overage : null,
      reset: typeof value.reset === "string" ? value.reset : null,
      periodStart: toNumber(value.periodStart),
      periodReset: toNumber(value.periodReset),
    };
  }
  return parseQuota({ result: { quota: value } }, fallbackPath);
}

export async function loadVendorQuota(conn: {
  token?: string;
  store: MozCacheStore;
  monthlyRowCap?: number;
  minIntervalMs?: number;
}): Promise<VendorQuotaView> {
  if (!isQuotaStore(conn.store)) {
    return { dataQuota: null, mozscapeQuota: null, quotaError: null };
  }
  try {
    const [dataRow, mozscapeRow] = await Promise.all([
      conn.store.getQuota(MOZ_QUOTA_PATH_DATA),
      conn.store.getQuota(MOZ_QUOTA_PATH_MOZSCAPE),
    ]);
    const dataQuotaSlice = dataRow
      ? storedMozQuotaSlice(dataRow.quota, MOZ_QUOTA_PATH_DATA)
      : null;
    const mozscapeSlice = mozscapeRow
      ? storedMozQuotaSlice(mozscapeRow.quota, MOZ_QUOTA_PATH_MOZSCAPE)
      : null;
    return {
      dataQuota:
        dataRow && dataQuotaSlice
          ? {
              pulledAt: dataRow.pulledAt,
              rowsCharged: 0,
              quota: dataQuotaSlice,
            }
          : null,
      mozscapeQuota:
        mozscapeRow && mozscapeSlice
          ? {
              pulledAt: mozscapeRow.pulledAt,
              rowsCharged: 0,
              quota: mozscapeSlice,
            }
          : null,
      quotaError: null,
    };
  } catch (error) {
    return {
      dataQuota: null,
      mozscapeQuota: null,
      quotaError:
        error instanceof Error ? error.message : "Moz quota cache read failed",
    };
  }
}
