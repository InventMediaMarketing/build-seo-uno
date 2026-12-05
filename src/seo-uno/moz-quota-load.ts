import { boundGlobalFetch } from "@/seo-uno/bound-fetch";
import { isQuotaStore } from "@/seo-uno/moz-d1";
import {
  MOZ_QUOTA_PATH_DATA,
  MOZ_QUOTA_PATH_MOZSCAPE,
  type MozCacheStore,
} from "@/seo-uno/moz";
import { fetchMozQuota } from "@/seo-uno/moz-fetch";

export type VendorQuotaView = {
  dataQuota: Awaited<ReturnType<typeof fetchMozQuota>> | null;
  mozscapeQuota: Awaited<ReturnType<typeof fetchMozQuota>> | null;
  quotaError: string | null;
};

export async function loadVendorQuota(conn: {
  token: string;
  store: MozCacheStore;
  monthlyRowCap: number;
  minIntervalMs: number;
}): Promise<VendorQuotaView> {
  const deps = {
    fetch: boundGlobalFetch,
    store: conn.store,
    throttle: { lastRequestAtMs: null as number | null },
    cap: conn.monthlyRowCap,
    minIntervalMs: conn.minIntervalMs,
  };
  try {
    const dataQuota = await fetchMozQuota(
      MOZ_QUOTA_PATH_DATA,
      conn.token,
      deps,
    );
    const mozscapeQuota = await fetchMozQuota(
      MOZ_QUOTA_PATH_MOZSCAPE,
      conn.token,
      deps,
    );
    if (isQuotaStore(conn.store)) {
      await conn.store.setQuota({
        path: MOZ_QUOTA_PATH_DATA,
        pulledAt: dataQuota.pulledAt,
        quota: dataQuota.quota,
      });
      await conn.store.setQuota({
        path: MOZ_QUOTA_PATH_MOZSCAPE,
        pulledAt: mozscapeQuota.pulledAt,
        quota: mozscapeQuota.quota,
      });
    }
    return { dataQuota, mozscapeQuota, quotaError: null };
  } catch (error) {
    return {
      dataQuota: null,
      mozscapeQuota: null,
      quotaError:
        error instanceof Error ? error.message : "Moz quota lookup failed",
    };
  }
}
