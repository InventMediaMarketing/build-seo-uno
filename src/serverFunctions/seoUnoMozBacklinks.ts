import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { boundGlobalFetch } from "@/seo-uno/bound-fetch";
import {
  type MozCacheStore,
  getMozConnectionStatus,
  parseMinIntervalMs,
  parseMonthlyRowCap,
  utcMonth,
} from "@/seo-uno/moz";
import {
  fetchMozAnchors,
  fetchMozGainedDomains,
  fetchMozLinkingDomains,
  fetchMozLinks,
  fetchMozLostDomains,
} from "@/seo-uno/moz-backlinks-fetch";
import {
  parseAnchors,
  parseGainedDomains,
  parseLinkingDomains,
  parseLinks,
  parseLostDomains,
} from "@/seo-uno/moz-backlinks-parse";
import { peekMozSection } from "@/seo-uno/moz-fetch";
import { type MozKvBinding, createKvMozStore } from "@/seo-uno/moz-kv";

const backlinksSectionSchema = z.enum([
  "links",
  "linking_domains",
  "anchors",
  "gained_lost",
]);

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

type CachedSlice<T> = {
  fromCache: true;
  pulledAt: string;
  rowsCharged: 0;
} & T;

export const getMozBacklinks = createServerFn({ method: "POST" })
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
      cached: {
        links: null as CachedSlice<{
          links: ReturnType<typeof parseLinks>;
        }> | null,
        linkingDomains: null as CachedSlice<{
          linkingDomains: ReturnType<typeof parseLinkingDomains>;
        }> | null,
        anchors: null as CachedSlice<{
          anchors: ReturnType<typeof parseAnchors>;
        }> | null,
        gained: null as CachedSlice<{
          gained: ReturnType<typeof parseGainedDomains>;
        }> | null,
        lost: null as CachedSlice<{
          lost: ReturnType<typeof parseLostDomains>;
        }> | null,
      },
    };
    if (!conn.connected || !conn.store || !query) return base;
    const now = new Date();
    const links = await peekMozSection(conn.store, "links", query, now);
    if (links) {
      base.cached.links = {
        fromCache: true,
        pulledAt: links.pulledAt,
        rowsCharged: 0,
        links: parseLinks(links.payload),
      };
    }
    const linkingDomains = await peekMozSection(
      conn.store,
      "linking_domains",
      query,
      now,
    );
    if (linkingDomains) {
      base.cached.linkingDomains = {
        fromCache: true,
        pulledAt: linkingDomains.pulledAt,
        rowsCharged: 0,
        linkingDomains: parseLinkingDomains(linkingDomains.payload),
      };
    }
    const anchors = await peekMozSection(conn.store, "anchors", query, now);
    if (anchors) {
      base.cached.anchors = {
        fromCache: true,
        pulledAt: anchors.pulledAt,
        rowsCharged: 0,
        anchors: parseAnchors(anchors.payload),
      };
    }
    const gained = await peekMozSection(conn.store, "gained", query, now);
    if (gained) {
      base.cached.gained = {
        fromCache: true,
        pulledAt: gained.pulledAt,
        rowsCharged: 0,
        gained: parseGainedDomains(gained.payload),
      };
    }
    const lost = await peekMozSection(conn.store, "lost", query, now);
    if (lost) {
      base.cached.lost = {
        fromCache: true,
        pulledAt: lost.pulledAt,
        rowsCharged: 0,
        lost: parseLostDomains(lost.payload),
      };
    }
    return base;
  });

export const pullMozBacklinksSection = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      section: backlinksSectionSchema,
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
    const options = { force };
    try {
      if (data.section === "links") {
        const result = await fetchMozLinks(domain, conn.token, deps, options);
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
      if (data.section === "linking_domains") {
        const result = await fetchMozLinkingDomains(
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
      if (data.section === "anchors") {
        const result = await fetchMozAnchors(domain, conn.token, deps, options);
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
      let gainedResult: Awaited<
        ReturnType<typeof fetchMozGainedDomains>
      > | null = null;
      let lostResult: Awaited<ReturnType<typeof fetchMozLostDomains>> | null =
        null;
      let gainedError: string | undefined;
      let lostError: string | undefined;
      try {
        gainedResult = await fetchMozGainedDomains(
          domain,
          conn.token,
          deps,
          options,
        );
      } catch (error) {
        gainedError =
          error instanceof Error
            ? error.message
            : "Moz gained-domain pull failed";
      }
      try {
        lostResult = await fetchMozLostDomains(
          domain,
          conn.token,
          deps,
          options,
        );
      } catch (error) {
        lostError =
          error instanceof Error
            ? error.message
            : "Moz lost-domain pull failed";
      }
      const rowsUsed = await conn.store.monthRowsUsed(utcMonth(new Date()));
      const ledger = {
        ...pub,
        rowsUsed,
        rowsLeft: Math.max(0, conn.monthlyRowCap - rowsUsed),
        query: domain,
      };
      if (!gainedResult && !lostResult) {
        return {
          ok: false as const,
          section: data.section,
          ...ledger,
          reason: gainedError ?? lostError ?? "Moz gained/lost pull failed",
        };
      }
      return {
        ok: true as const,
        section: data.section,
        ...ledger,
        rowsCharged:
          (gainedResult?.rowsCharged ?? 0) + (lostResult?.rowsCharged ?? 0),
        fromCache: Boolean(gainedResult?.fromCache && lostResult?.fromCache),
        gained: gainedResult,
        lost: lostResult,
        gainedError,
        lostError,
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
        reason:
          error instanceof Error ? error.message : "Moz backlinks pull failed",
      };
    }
  });
