import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  type MozCacheStore,
  type MozKvBinding,
  createKvMozStore,
  fetchMozSiteMetrics,
  getMozConnectionStatus,
  parseMinIntervalMs,
  parseMonthlyRowCap,
  utcMonth,
} from "@/seo-uno/moz";
import { boundGlobalFetch } from "@/seo-uno/bound-fetch";

function isKvBinding(value: unknown): value is MozKvBinding {
  if (typeof value !== "object" || value === null) return false;
  if (!("get" in value) || !("put" in value)) return false;
  return typeof value.get === "function" && typeof value.put === "function";
}

async function mozStore(): Promise<MozCacheStore | null> {
  const workers = await getWorkersEnv();
  return isKvBinding(workers?.KV) ? createKvMozStore(workers.KV) : null;
}

const throttle = { lastRequestAtMs: null as number | null };

async function connectionAndUsage() {
  const flagValue = await getOptionalEnvValue("SEO_UNO_MOZ_ENABLED");
  const token = await getOptionalEnvValue("MOZ_API_TOKEN");
  const capRaw = await getOptionalEnvValue("MOZ_MONTHLY_ROW_CAP");
  const intervalRaw = await getOptionalEnvValue("MOZ_MIN_INTERVAL_MS");
  const status = getMozConnectionStatus({ flagValue, token });
  const monthlyRowCap = parseMonthlyRowCap(capRaw);
  const minIntervalMs = parseMinIntervalMs(intervalRaw);
  const store = await mozStore();
  const rowsUsed = store ? await store.monthRowsUsed(utcMonth(new Date())) : 0;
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

export const getMozStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async () => {
    const {
      token: _token,
      store: _store,
      ...publicStatus
    } = await connectionAndUsage();
    return publicStatus;
  });

export const getMozSiteMetrics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async ({ context }) => {
    const conn = await connectionAndUsage();
    const domain = context.project.domain;
    const base = {
      connected: conn.connected,
      flaggedOn: conn.flaggedOn,
      hasToken: conn.hasToken,
      provider: conn.provider,
      source: conn.source,
      monthlyRowCap: conn.monthlyRowCap,
      minIntervalMs: conn.minIntervalMs,
      rowsUsed: conn.rowsUsed,
      rowsLeft: conn.rowsLeft,
      query: domain?.trim() || undefined,
      fromCache: false,
      rowsCharged: 0,
      metrics: {
        domainAuthority: null as number | null,
        pageAuthority: null as number | null,
        spamScore: null as number | null,
      },
      pulledAt: null as string | null,
      reason: conn.reason,
    };
    if (!conn.connected) {
      return { ok: false, blocked: true, ...base };
    }
    if (!domain?.trim()) {
      return {
        ok: false,
        blocked: true,
        ...base,
        reason:
          "This project has no domain, so no Moz site-metrics call was made.",
      };
    }
    if (!conn.store) {
      return {
        ok: false,
        blocked: true,
        ...base,
        query: domain,
        reason:
          "Moz KV store is not available in this environment. No live call was made.",
      };
    }
    try {
      const result = await fetchMozSiteMetrics(domain, conn.token, {
        fetch: boundGlobalFetch,
        store: conn.store,
        throttle,
        cap: conn.monthlyRowCap,
        minIntervalMs: conn.minIntervalMs,
      });
      const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
      return {
        ok: true,
        blocked: false,
        connected: true,
        flaggedOn: true,
        hasToken: true,
        provider: conn.provider,
        source: conn.source,
        monthlyRowCap: conn.monthlyRowCap,
        minIntervalMs: conn.minIntervalMs,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        query: result.query,
        fromCache: result.fromCache,
        rowsCharged: result.rowsCharged,
        metrics: result.metrics,
        pulledAt: result.pulledAt,
        reason: result.fromCache
          ? "served from the monthly Moz cache; no row charged"
          : "live Moz site metrics (1 row)",
      };
    } catch (error) {
      const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
      const message =
        error instanceof Error ? error.message : "Moz site-metrics call failed";
      return {
        ok: false,
        blocked: true,
        ...base,
        query: domain,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        reason: message,
      };
    }
  });
