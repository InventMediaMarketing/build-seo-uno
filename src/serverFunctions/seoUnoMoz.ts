import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { boundGlobalFetch } from "@/seo-uno/bound-fetch";
import {
  type MozCacheStore,
  MOZ_QUOTA_PATH_DATA,
  MOZ_QUOTA_PATH_MOZSCAPE,
  getMozConnectionStatus,
  parseMinIntervalMs,
  parseMonthlyRowCap,
  utcMonth,
} from "@/seo-uno/moz";
import {
  fetchMozBrandAuthority,
  fetchMozDistributions,
  fetchMozHistories,
  fetchMozIndex,
  fetchMozQuota,
  fetchMozSiteMetrics,
  peekMozSection,
} from "@/seo-uno/moz-fetch";
import { type MozKvBinding, createKvMozStore } from "@/seo-uno/moz-kv";
import {
  parseBrandAuthority,
  parseDistributions,
  parseHistories,
  parseSiteMetrics,
} from "@/seo-uno/moz-parse";

const hubSectionSchema = z.enum(["site", "distributions", "history", "brand"]);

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

function publicConn(conn: Awaited<ReturnType<typeof connectionAndUsage>>) {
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

function runner(conn: Awaited<ReturnType<typeof connectionAndUsage>>) {
  if (!conn.store) {
    throw new Error(
      "Moz KV store is not available in this environment. No live call was made.",
    );
  }
  return {
    fetch: boundGlobalFetch,
    store: conn.store,
    throttle,
    cap: conn.monthlyRowCap,
    minIntervalMs: conn.minIntervalMs,
  };
}

export const getMozHub = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async ({ context }) => {
    const conn = await connectionAndUsage();
    const query = context.project.domain?.trim()
      ? context.project.domain
      : undefined;
    const base = {
      ...publicConn(conn),
      query,
      dataQuota: null as Awaited<ReturnType<typeof fetchMozQuota>> | null,
      mozscapeQuota: null as Awaited<ReturnType<typeof fetchMozQuota>> | null,
      index: null as Awaited<ReturnType<typeof fetchMozIndex>> | null,
      quotaError: null as string | null,
      cached: {
        site: null as {
          fromCache: true;
          pulledAt: string;
          rowsCharged: 0;
          metrics: ReturnType<typeof parseSiteMetrics>;
        } | null,
        distributions: null as {
          fromCache: true;
          pulledAt: string;
          rowsCharged: 0;
          distributions: ReturnType<typeof parseDistributions>;
        } | null,
        history: null as {
          fromCache: true;
          pulledAt: string;
          rowsCharged: 0;
          histories: ReturnType<typeof parseHistories>;
        } | null,
        brand: null as {
          fromCache: true;
          pulledAt: string;
          rowsCharged: 0;
          brand: ReturnType<typeof parseBrandAuthority>;
        } | null,
      },
    };
    if (!conn.connected || !conn.store) {
      return base;
    }
    const deps = runner(conn);
    try {
      const [dataQuota, mozscapeQuota, index] = await Promise.all([
        fetchMozQuota(MOZ_QUOTA_PATH_DATA, conn.token, deps),
        fetchMozQuota(MOZ_QUOTA_PATH_MOZSCAPE, conn.token, deps),
        fetchMozIndex(conn.token, deps),
      ]);
      base.dataQuota = dataQuota;
      base.mozscapeQuota = mozscapeQuota;
      base.index = index;
    } catch (error) {
      base.quotaError =
        error instanceof Error
          ? error.message
          : "Moz quota or index lookup failed";
    }
    if (!query) return base;
    const now = new Date();
    const site = await peekMozSection(conn.store, "site", query, now);
    if (site) {
      base.cached.site = {
        fromCache: true,
        pulledAt: site.pulledAt,
        rowsCharged: 0,
        metrics: parseSiteMetrics(site.payload),
      };
    }
    const distributions = await peekMozSection(
      conn.store,
      "distributions",
      query,
      now,
    );
    if (distributions) {
      base.cached.distributions = {
        fromCache: true,
        pulledAt: distributions.pulledAt,
        rowsCharged: 0,
        distributions: parseDistributions(distributions.payload),
      };
    }
    const history = await peekMozSection(conn.store, "history", query, now);
    if (history) {
      base.cached.history = {
        fromCache: true,
        pulledAt: history.pulledAt,
        rowsCharged: 0,
        histories: parseHistories(history.payload),
      };
    }
    const brand = await peekMozSection(conn.store, "brand", query, now);
    if (brand) {
      base.cached.brand = {
        fromCache: true,
        pulledAt: brand.pulledAt,
        rowsCharged: 0,
        brand: parseBrandAuthority(brand.payload),
      };
    }
    return base;
  });

export const pullMozHubSection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      section: hubSectionSchema,
      force: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const conn = await connectionAndUsage();
    const domain = context.project.domain;
    const force = data.force === true;
    const pub = publicConn(conn);
    if (!conn.connected) {
      return { ok: false as const, ...pub, reason: conn.reason };
    }
    if (!domain?.trim()) {
      return {
        ok: false as const,
        ...pub,
        reason: "This project has no domain, so no Moz call was made.",
      };
    }
    if (!conn.store) {
      return {
        ok: false as const,
        ...pub,
        query: domain,
        reason:
          "Moz KV store is not available in this environment. No live call was made.",
      };
    }
    const deps = runner(conn);
    try {
      const options = { force };
      if (data.section === "site") {
        const result = await fetchMozSiteMetrics(
          domain,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
        return {
          ok: true as const,
          section: data.section,
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          ...result,
        };
      }
      if (data.section === "distributions") {
        const result = await fetchMozDistributions(
          domain,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
        return {
          ok: true as const,
          section: data.section,
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          ...result,
        };
      }
      if (data.section === "history") {
        const result = await fetchMozHistories(
          domain,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
        return {
          ok: true as const,
          section: data.section,
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          ...result,
        };
      }
      const result = await fetchMozBrandAuthority(
        domain,
        conn.token,
        deps,
        options,
      );
      const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
      return {
        ok: true as const,
        section: data.section,
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        ...result,
      };
    } catch (error) {
      const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
      return {
        ok: false as const,
        section: data.section,
        ...pub,
        query: domain,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        reason: error instanceof Error ? error.message : "Moz hub pull failed",
      };
    }
  });
