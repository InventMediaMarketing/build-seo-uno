import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue, getWorkersEnv } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  SERPAPI_ENGINES,
  type SerpApiKvStore,
  getSerpApiConnectionStatus,
  parseMonthlySearchCap,
  runSerpApiSearch,
  utcMonth,
  usageKey,
} from "@/seo-uno/serpapi";
import { boundGlobalFetch } from "@/seo-uno/bound-fetch";

function isKvStore(value: unknown): value is SerpApiKvStore {
  if (typeof value !== "object" || value === null) return false;
  if (!("get" in value) || !("put" in value)) return false;
  return typeof value.get === "function" && typeof value.put === "function";
}

async function kvStore(): Promise<SerpApiKvStore | null> {
  const workers = await getWorkersEnv();
  return isKvStore(workers?.KV) ? workers.KV : null;
}

async function readUsage(store: SerpApiKvStore | null): Promise<number> {
  if (!store) return 0;
  const raw = await store.get(usageKey(utcMonth(new Date())));
  if (!raw?.trim()) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export const getSerpApiStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async () => {
    const flagValue = await getOptionalEnvValue("SEO_UNO_SERPAPI_ENABLED");
    const apiKey = await getOptionalEnvValue("SERPAPI_API_KEY");
    const capRaw = await getOptionalEnvValue("SERPAPI_MONTHLY_CAP");
    const searchesUsed = await readUsage(await kvStore());
    return getSerpApiConnectionStatus({
      flagValue,
      apiKey,
      capRaw,
      searchesUsed,
    });
  });

export const runLiveSerpCheck = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      engine: z.enum(SERPAPI_ENGINES),
      query: z.string().trim().min(1).max(200),
      location: z.string().trim().max(200).default(""),
    }),
  )
  .handler(async ({ data }) => {
    const flagValue = await getOptionalEnvValue("SEO_UNO_SERPAPI_ENABLED");
    const apiKey = (await getOptionalEnvValue("SERPAPI_API_KEY")) ?? "";
    const capRaw = await getOptionalEnvValue("SERPAPI_MONTHLY_CAP");
    const store = await kvStore();
    if (!store) {
      const status = getSerpApiConnectionStatus({
        flagValue,
        apiKey,
        capRaw,
        searchesUsed: 0,
      });
      return {
        ok: false,
        blocked: false,
        fromCache: false,
        reason: status.connected
          ? "SerpApi KV store is not available in this environment."
          : status.reason,
        engine: data.engine,
        query: data.query,
        location: data.location,
        provider: status.provider,
        source: status.source,
        pulledAt: null,
        rows: [],
        monthlyCap: status.monthlyCap,
        searchesUsed: status.searchesUsed,
        searchesLeft: status.searchesLeft,
      };
    }
    return runSerpApiSearch(
      {
        engine: data.engine,
        query: data.query,
        location: data.location,
        apiKey,
      },
      {
        fetch: boundGlobalFetch,
        store,
        cap: parseMonthlySearchCap(capRaw),
      },
      { flagValue, capRaw },
    );
  });
