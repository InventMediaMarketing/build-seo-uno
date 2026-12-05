import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { boundGlobalFetch } from "@/seo-uno/bound-fetch";
import {
  getMozConnectionStatus,
  parseMinIntervalMs,
  parseMonthlyRowCap,
  cacheMonth,
} from "@/seo-uno/moz";
import { MOZ_STORE_MISSING, mozStore } from "@/seo-uno/moz-store";

const throttle = { lastRequestAtMs: null as number | null };

export async function connectionAndUsage() {
  const flagValue = await getOptionalEnvValue("SEO_UNO_MOZ_ENABLED");
  const token = await getOptionalEnvValue("MOZ_API_TOKEN");
  const capRaw = await getOptionalEnvValue("MOZ_MONTHLY_ROW_CAP");
  const intervalRaw = await getOptionalEnvValue("MOZ_MIN_INTERVAL_MS");
  const status = getMozConnectionStatus({ flagValue, token });
  const monthlyRowCap = parseMonthlyRowCap(capRaw);
  const minIntervalMs = parseMinIntervalMs(intervalRaw);
  const store = await mozStore();
  const rowsUsed = store
    ? await store.monthRowsUsed(cacheMonth(new Date()))
    : 0;
  const rowsLeft = Math.max(0, monthlyRowCap - rowsUsed);
  return {
    ...status,
    token: token ?? "",
    monthlyRowCap,
    minIntervalMs,
    rowsUsed,
    rowsLeft,
    store,
  };
}

export function publicConn(
  conn: Awaited<ReturnType<typeof connectionAndUsage>>,
) {
  return {
    connected: conn.connected,
    flaggedOn: conn.flaggedOn,
    hasToken: conn.hasToken,
    provider: conn.provider,
    source: conn.source,
    monthlyRowCap: conn.monthlyRowCap,
    minIntervalMs: conn.minIntervalMs,
    rowsUsed: conn.rowsUsed,
    rowsLeft: conn.rowsLeft,
    reason: conn.reason,
  };
}

export function runner(conn: Awaited<ReturnType<typeof connectionAndUsage>>) {
  if (!conn.store) {
    throw new Error(MOZ_STORE_MISSING);
  }
  return {
    fetch: boundGlobalFetch,
    store: conn.store,
    throttle,
    cap: conn.monthlyRowCap,
    minIntervalMs: conn.minIntervalMs,
  };
}
