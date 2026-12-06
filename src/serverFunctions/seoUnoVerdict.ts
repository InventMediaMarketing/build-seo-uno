import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Ga4Service } from "@/server/features/ga4/services/Ga4Service";
import { GscService } from "@/server/features/gsc/services/GscService";
import { getWorkersEnv } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { mozStore } from "@/seo-uno/moz-store";
import { SERPAPI_ENGINES } from "@/seo-uno/serpapi";
import {
  loadVerdictLine,
  type VerdictCacheStore,
} from "@/seo-uno/verdict-line-load";
import { loadVitalsTiles } from "@/seo-uno/vitals-tiles-load";

function isStore(value: unknown): value is VerdictCacheStore {
  if (typeof value !== "object" || value === null) return false;
  if (!("get" in value) || typeof value.get !== "function") return false;
  return true;
}

export const getProjectVerdict = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    z.object({
      projectId: z.string().min(1),
      query: z.string().trim().max(200).optional(),
      location: z.string().trim().max(200).optional(),
      engine: z.enum(SERPAPI_ENGINES).optional(),
    }),
  )
  .handler(async ({ data, context }) => {
    const workers = await getWorkersEnv();
    const store = isStore(workers?.KV) ? workers.KV : null;
    const domain = context.project.domain?.trim() ?? "";
    const load = {
      siteHost: domain,
      store,
      query: data.query,
      location: data.location,
      engine: data.engine,
    };
    // Connection rows only — no Google API pull.
    const [gscRow, ga4Row, moz] = await Promise.all([
      GscService.getConnection(data.projectId),
      Ga4Service.getConnection(data.projectId),
      mozStore(),
    ]);
    const [verdict, tiles] = await Promise.all([
      loadVerdictLine({
        ...load,
        gsc: gscRow
          ? { connected: true, label: gscRow.siteUrl }
          : { connected: false, label: null },
        ga4: ga4Row
          ? { connected: true, label: ga4Row.propertyDisplayName }
          : { connected: false, label: null },
      }),
      loadVitalsTiles({
        ...load,
        mozStore: moz,
      }),
    ]);
    return { verdict, tiles };
  });
