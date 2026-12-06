import { z } from "zod";
import { Ga4Service } from "@/server/features/ga4/services/Ga4Service";
import { GscService } from "@/server/features/gsc/services/GscService";
import { getWorkersEnv } from "@/server/lib/runtime-env";
import { mozStore } from "@/seo-uno/moz-store";
import { SERPAPI_ENGINES } from "@/seo-uno/serpapi";
import { loadSiteBrief } from "@/seo-uno/site-brief-load";
import { loadVendorUsageFromEnv } from "@/seo-uno/vendor-usage-load";
import type { VerdictCacheStore } from "@/seo-uno/verdict-line-load";

function isStore(value: unknown): value is VerdictCacheStore {
  if (typeof value !== "object" || value === null) return false;
  if (!("get" in value) || typeof value.get !== "function") return false;
  return true;
}

export const siteBriefQuerySchema = z.object({
  query: z.string().trim().max(200).optional(),
  location: z.string().trim().max(200).optional(),
  engine: z.enum(SERPAPI_ENGINES).optional(),
});

export async function loadSiteBriefForProject(input: {
  projectId: string;
  domain: string;
  query?: string;
  location?: string;
  engine?: (typeof SERPAPI_ENGINES)[number];
}) {
  const workers = await getWorkersEnv();
  const store = isStore(workers?.KV) ? workers.KV : null;
  const load = {
    siteHost: input.domain,
    store,
    query: input.query,
    location: input.location,
    engine: input.engine,
  };
  const [gscRow, ga4Row, moz, usage] = await Promise.all([
    GscService.getConnection(input.projectId),
    Ga4Service.getConnection(input.projectId),
    mozStore(),
    loadVendorUsageFromEnv(),
  ]);
  return loadSiteBrief({
    ...load,
    mozStore: moz,
    usage,
    gsc: gscRow
      ? { connected: true, label: gscRow.siteUrl }
      : { connected: false, label: null },
    ga4: ga4Row
      ? { connected: true, label: ga4Row.propertyDisplayName }
      : { connected: false, label: null },
  });
}
