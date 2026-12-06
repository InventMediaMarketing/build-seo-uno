import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { cacheMonth } from "@/seo-uno/moz";
import {
  fetchMozKeywordMetrics,
  fetchMozKeywordSerp,
  peekMozKeywordSection,
} from "@/seo-uno/moz-keyword-fetch";
import {
  finishSuggestionLookup,
  startMozSuggestions,
} from "@/seo-uno/moz-keyword-suggestions";
import {
  officialMozErrorMessage,
  parseKeywordMetrics,
  parseKeywordSerp,
  parseKeywordSuggestions,
} from "@/seo-uno/moz-keyword-parse";
import { loadVendorQuota } from "@/seo-uno/moz-quota-load";
import {
  connectionAndUsage,
  publicConn,
  runner,
} from "@/serverFunctions/seoUnoMozOverviewRuntime";

const keywordSectionSchema = z.enum(["metrics", "suggestions", "serp"]);

type CachedSlice<T> = {
  fromCache: true;
  pulledAt: string;
  rowsCharged: 0;
} & T;

const keywordInput = z.object({
  projectId: z.string().min(1),
  keyword: z.string(),
});

function fail(
  pub: ReturnType<typeof publicConn>,
  reason: string,
  section?: z.infer<typeof keywordSectionSchema>,
) {
  return { ok: false as const, ...pub, reason, section };
}

export const getMozKeywordResearch = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(keywordInput)
  .handler(async ({ context, data }) => {
    const conn = await connectionAndUsage();
    const keyword = data.keyword.trim();
    const base = {
      ...publicConn(conn),
      keyword,
      projectDomain: context.project.domain?.trim() || null,
      dataQuota: null as Awaited<
        ReturnType<typeof loadVendorQuota>
      >["dataQuota"],
      mozscapeQuota: null as Awaited<
        ReturnType<typeof loadVendorQuota>
      >["mozscapeQuota"],
      quotaError: null as string | null,
      cached: {
        metrics: null as CachedSlice<{
          metrics: ReturnType<typeof parseKeywordMetrics>;
        }> | null,
        suggestions: null as CachedSlice<{
          suggestions: ReturnType<typeof parseKeywordSuggestions>;
        }> | null,
        serp: null as CachedSlice<{
          serp: ReturnType<typeof parseKeywordSerp>;
        }> | null,
      },
    };
    if (conn.connected && conn.store) {
      const quota = await loadVendorQuota({ ...conn, store: conn.store });
      base.dataQuota = quota.dataQuota;
      base.mozscapeQuota = quota.mozscapeQuota;
      base.quotaError = quota.quotaError;
    }
    if (!conn.connected || !conn.store || !keyword) return base;
    const now = new Date();
    const metrics = await peekMozKeywordSection(
      conn.store,
      "kw_metrics",
      keyword,
      now,
    );
    if (metrics) {
      base.cached.metrics = {
        fromCache: true,
        pulledAt: metrics.pulledAt,
        rowsCharged: 0,
        metrics: parseKeywordMetrics(metrics.payload),
      };
    }
    const suggestions = await peekMozKeywordSection(
      conn.store,
      "kw_suggest",
      keyword,
      now,
    );
    if (suggestions) {
      base.cached.suggestions = {
        fromCache: true,
        pulledAt: suggestions.pulledAt,
        rowsCharged: 0,
        suggestions: parseKeywordSuggestions(suggestions.payload),
      };
    }
    const serp = await peekMozKeywordSection(
      conn.store,
      "kw_serp",
      keyword,
      now,
    );
    if (serp) {
      base.cached.serp = {
        fromCache: true,
        pulledAt: serp.pulledAt,
        rowsCharged: 0,
        serp: parseKeywordSerp(serp.payload),
      };
    }
    return base;
  });

export const pullMozKeywordSection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    keywordInput.extend({
      section: keywordSectionSchema,
      force: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const conn = await connectionAndUsage();
    const pub = publicConn(conn);
    const keyword = data.keyword.trim();
    if (!conn.connected || !conn.store) {
      return fail(pub, pub.reason ?? "Moz is not connected.", data.section);
    }
    if (!keyword) {
      return fail(pub, "Enter a keyword to pull Moz data.", data.section);
    }
    const options = { force: data.force === true };
    const deps = runner(conn);
    try {
      if (data.section === "metrics") {
        const result = await fetchMozKeywordMetrics(
          keyword,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store.monthRowsUsed(cacheMonth(new Date()));
        return {
          ok: true as const,
          section: data.section,
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
          metrics: {
            fromCache: result.fromCache,
            pulledAt: result.pulledAt,
            rowsCharged: result.rowsCharged,
            metrics: result.metrics,
          },
        };
      }
      if (data.section === "suggestions") {
        const result = await startMozSuggestions(
          keyword,
          conn.token,
          deps,
          options,
        );
        const rowsUsed = await conn.store.monthRowsUsed(cacheMonth(new Date()));
        const ledger = {
          ...pub,
          rowsUsed,
          rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        };
        if (result.suggestions) {
          return {
            ok: true as const,
            section: data.section,
            ...ledger,
            suggestions: {
              fromCache: result.fromCache,
              pulledAt: result.pulledAt,
              rowsCharged: result.rowsCharged,
              suggestions: result.suggestions,
            },
          };
        }
        return {
          ok: true as const,
          section: data.section,
          ...ledger,
          pending: true,
          asyncId: result.asyncId,
        };
      }
      const result = await fetchMozKeywordSerp(
        keyword,
        conn.token,
        deps,
        options,
      );
      const rowsUsed = await conn.store.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: true as const,
        section: data.section,
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        serp: {
          fromCache: result.fromCache,
          pulledAt: result.pulledAt,
          rowsCharged: result.rowsCharged,
          serp: result.serp,
        },
      };
    } catch (error) {
      const rowsUsed = await conn.store.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: false as const,
        section: data.section,
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        reason:
          error instanceof Error
            ? officialMozErrorMessage(error.message)
            : "Moz keyword research pull failed",
      };
    }
  });

export const lookupMozSuggestionJob = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    keywordInput.extend({
      asyncId: z.string().min(1),
    }),
  )
  .handler(async ({ data }) => {
    const conn = await connectionAndUsage();
    const pub = publicConn(conn);
    const keyword = data.keyword.trim();
    if (!conn.connected || !conn.store) {
      return fail(pub, pub.reason ?? "Moz is not connected.", "suggestions");
    }
    if (!keyword) {
      return fail(pub, "Enter a keyword to pull Moz data.", "suggestions");
    }
    try {
      const result = await finishSuggestionLookup(
        keyword,
        conn.token,
        data.asyncId,
        runner(conn),
      );
      const rowsUsed = await conn.store.monthRowsUsed(cacheMonth(new Date()));
      const ledger = {
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
      };
      if (result.suggestions) {
        return {
          ok: true as const,
          section: "suggestions" as const,
          ...ledger,
          suggestions: {
            fromCache: result.fromCache,
            pulledAt: result.pulledAt,
            rowsCharged: result.rowsCharged,
            suggestions: result.suggestions,
          },
        };
      }
      return {
        ok: true as const,
        section: "suggestions" as const,
        ...ledger,
        pending: true,
        asyncId: result.asyncId,
      };
    } catch (error) {
      const rowsUsed = await conn.store.monthRowsUsed(cacheMonth(new Date()));
      return {
        ok: false as const,
        section: "suggestions" as const,
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        reason:
          error instanceof Error
            ? officialMozErrorMessage(error.message)
            : "Moz suggestion lookup failed",
      };
    }
  });
