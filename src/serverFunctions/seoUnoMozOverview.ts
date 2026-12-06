import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { type MozCacheStore, cacheMonth } from "@/seo-uno/moz";
import {
  finishCompetitorLookup,
  startMozCompetitors,
} from "@/seo-uno/moz-overview-competitors";
import {
  fetchMozIntersect,
  fetchMozRankingCount,
  fetchMozRankingList,
  fetchMozTopPages,
} from "@/seo-uno/moz-overview-fetch";
import {
  parseCompetitors,
  parseIntersect,
  parseRankingCount,
  parseRankingKeywords,
  parseTopPages,
  topCompetitorDomains,
} from "@/seo-uno/moz-overview-parse";
import { peekMozSection } from "@/seo-uno/moz-fetch";
import { loadVendorQuota } from "@/seo-uno/moz-quota-load";
import {
  connectionAndUsage,
  publicConn,
  runner,
} from "@/serverFunctions/seoUnoMozOverviewRuntime";

const overviewSectionSchema = z.enum([
  "top_pages",
  "ranking",
  "competitors",
  "intersect",
]);

type CachedSlice<T> = {
  fromCache: true;
  pulledAt: string;
  rowsCharged: 0;
} & T;

export const getMozDomainOverview = createServerFn({ method: "POST" })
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
      dataQuota: null as Awaited<
        ReturnType<typeof loadVendorQuota>
      >["dataQuota"],
      mozscapeQuota: null as Awaited<
        ReturnType<typeof loadVendorQuota>
      >["mozscapeQuota"],
      quotaError: null as string | null,
      cached: {
        topPages: null as CachedSlice<{
          topPages: ReturnType<typeof parseTopPages>;
        }> | null,
        rankingCount: null as CachedSlice<{
          count: ReturnType<typeof parseRankingCount>;
        }> | null,
        rankingList: null as CachedSlice<{
          keywords: ReturnType<typeof parseRankingKeywords>;
        }> | null,
        competitors: null as CachedSlice<{
          competitors: ReturnType<typeof parseCompetitors>;
        }> | null,
        intersect: null as CachedSlice<{
          intersect: ReturnType<typeof parseIntersect>;
        }> | null,
      },
    };
    if (conn.connected && conn.store) {
      const quota = await loadVendorQuota({ ...conn, store: conn.store });
      base.dataQuota = quota.dataQuota;
      base.mozscapeQuota = quota.mozscapeQuota;
      base.quotaError = quota.quotaError;
    }
    if (!conn.connected || !conn.store || !query) return base;
    const now = new Date();
    const topPages = await peekMozSection(conn.store, "top_pages", query, now);
    if (topPages) {
      base.cached.topPages = {
        fromCache: true,
        pulledAt: topPages.pulledAt,
        rowsCharged: 0,
        topPages: parseTopPages(topPages.payload),
      };
    }
    const rankingCount = await peekMozSection(
      conn.store,
      "ranking_count",
      query,
      now,
    );
    if (rankingCount) {
      base.cached.rankingCount = {
        fromCache: true,
        pulledAt: rankingCount.pulledAt,
        rowsCharged: 0,
        count: parseRankingCount(rankingCount.payload),
      };
    }
    const rankingList = await peekMozSection(
      conn.store,
      "ranking_list",
      query,
      now,
    );
    if (rankingList) {
      base.cached.rankingList = {
        fromCache: true,
        pulledAt: rankingList.pulledAt,
        rowsCharged: 0,
        keywords: parseRankingKeywords(rankingList.payload),
      };
    }
    const competitors = await peekMozSection(
      conn.store,
      "competitors",
      query,
      now,
    );
    if (competitors) {
      base.cached.competitors = {
        fromCache: true,
        pulledAt: competitors.pulledAt,
        rowsCharged: 0,
        competitors: parseCompetitors(competitors.payload),
      };
    }
    const domains = base.cached.competitors
      ? topCompetitorDomains(base.cached.competitors.competitors.rows, 2)
      : [];
    const intersect = await peekMozSection(conn.store, "intersect", query, now);
    if (intersect) {
      base.cached.intersect = {
        fromCache: true,
        pulledAt: intersect.pulledAt,
        rowsCharged: 0,
        intersect: parseIntersect(intersect.payload, domains),
      };
    }
    return base;
  });

function notReady(
  pub: ReturnType<typeof publicConn>,
  domain: string | null | undefined,
  store: MozCacheStore | null,
  connected: boolean,
) {
  if (!connected) return { ok: false as const, ...pub, reason: pub.reason };
  if (!domain?.trim()) {
    return {
      ok: false as const,
      ...pub,
      reason: "This project has no domain, so no Moz call was made.",
    };
  }
  if (!store) {
    return {
      ok: false as const,
      ...pub,
      query: domain,
      reason:
        "Moz KV store is not available in this environment. No live call was made.",
    };
  }
  return null;
}

export const pullMozOverviewSection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      section: overviewSectionSchema,
      force: z.boolean().optional(),
    }),
  )
  .handler(async ({ context, data }) => {
    const conn = await connectionAndUsage();
    const domain = context.project.domain;
    const force = data.force === true;
    const pub = publicConn(conn);
    const blocked = notReady(pub, domain, conn.store, conn.connected);
    if (blocked) return blocked;
    const deps = runner(conn);
    const options = { force };
    try {
      if (data.section === "top_pages") {
        const result = await fetchMozTopPages(
          domain!,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store!.monthRowsUsed(
          cacheMonth(new Date()),
        );
        return {
          ok: true as const,
          section: data.section,
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          ...result,
        };
      }
      if (data.section === "ranking") {
        let count = null as Awaited<
          ReturnType<typeof fetchMozRankingCount>
        > | null;
        let keywords = null as Awaited<
          ReturnType<typeof fetchMozRankingList>
        > | null;
        let countError: string | undefined;
        let listError: string | undefined;
        try {
          count = await fetchMozRankingCount(
            domain!,
            conn.token,
            deps,
            options,
          );
        } catch (error) {
          countError =
            error instanceof Error
              ? error.message
              : "Moz ranking-count pull failed";
        }
        try {
          keywords = await fetchMozRankingList(
            domain!,
            conn.token,
            deps,
            options,
          );
        } catch (error) {
          listError =
            error instanceof Error
              ? error.message
              : "Moz ranking-list pull failed";
        }
        const rowsUsed = await conn.store!.monthRowsUsed(
          cacheMonth(new Date()),
        );
        const ledger = {
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          query: domain,
        };
        if (!count && !keywords) {
          return {
            ok: false as const,
            section: data.section,
            ...ledger,
            reason: countError ?? listError ?? "Moz ranking pull failed",
          };
        }
        return {
          ok: true as const,
          section: data.section,
          ...ledger,
          rowsCharged: (count?.rowsCharged ?? 0) + (keywords?.rowsCharged ?? 0),
          fromCache: Boolean(count?.fromCache && keywords?.fromCache),
          count,
          keywords,
          countError,
          listError,
        };
      }
      if (data.section === "competitors") {
        const result = await startMozCompetitors(
          domain!,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store!.monthRowsUsed(
          cacheMonth(new Date()),
        );
        return {
          ok: true as const,
          section: data.section,
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          ...result,
        };
      }
      const competitors = await peekMozSection(
        conn.store!,
        "competitors",
        domain!,
        new Date(),
      );
      const domains = competitors
        ? topCompetitorDomains(parseCompetitors(competitors.payload).rows, 2)
        : [];
      if (domains.length === 0) {
        return {
          ok: false as const,
          section: data.section,
          ...pub,
          query: domain,
          reason: "Need competitors before a link-gap pull.",
        };
      }
      const result = await fetchMozIntersect(
        domain!,
        conn.token,
        deps,
        domains,
        options,
      );
      const rowsUsed = await conn.store!.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: true as const,
        section: data.section,
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        ...result,
      };
    } catch (error) {
      const rowsUsed = await conn.store!.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: false as const,
        section: data.section,
        ...pub,
        query: domain,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        reason:
          error instanceof Error
            ? error.message
            : "Moz domain overview pull failed",
      };
    }
  });

export const lookupMozCompetitorJob = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      asyncId: z.string().min(1),
    }),
  )
  .handler(async ({ context, data }) => {
    const conn = await connectionAndUsage();
    const domain = context.project.domain;
    const pub = publicConn(conn);
    const blocked = notReady(pub, domain, conn.store, conn.connected);
    if (blocked) return blocked;
    try {
      const result = await finishCompetitorLookup(
        domain!,
        conn.token,
        data.asyncId,
        runner(conn),
      );
      const rowsUsed = await conn.store!.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: true as const,
        section: "competitors" as const,
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        ...result,
      };
    } catch (error) {
      const rowsUsed = await conn.store!.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: false as const,
        section: "competitors" as const,
        ...pub,
        query: domain,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        reason:
          error instanceof Error
            ? error.message
            : "Moz competitor lookup failed",
      };
    }
  });
