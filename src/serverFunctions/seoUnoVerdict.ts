import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getWorkersEnv } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { SERPAPI_ENGINES } from "@/seo-uno/serpapi";
import {
  loadVerdictLine,
  type VerdictCacheStore,
} from "@/seo-uno/verdict-line-load";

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
    return loadVerdictLine({
      siteHost: domain,
      store,
      query: data.query,
      location: data.location,
      engine: data.engine,
    });
  });
