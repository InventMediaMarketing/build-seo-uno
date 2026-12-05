/**
 * Worker glue for the Keyword Planner feed: real env reader and the 30-day
 * cache on the fork's object store (R2, or the KV fallback). Kept apart from
 * service.ts so the service stays free of `cloudflare:workers` and is unit
 * testable with fakes.
 */
import { objectStore } from "@/seo-uno/object-store";
import { getGoogleOAuthClientConfig } from "@/server/features/google/oauth-config";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import type { FeedCache, KeywordPlannerServiceDeps } from "./service";

const CACHE_PREFIX = "feeds/keyword-planner/";

export function objectStoreFeedCache(): FeedCache {
  const store = objectStore();
  return {
    async get(key) {
      const obj = await store.get(`${CACHE_PREFIX}${key}`);
      return obj ? await obj.text() : null;
    },
    async put(key, value) {
      await store.put(`${CACHE_PREFIX}${key}`, value, {
        httpMetadata: { contentType: "application/json" },
      });
    },
    async delete(key) {
      await store.delete(`${CACHE_PREFIX}${key}`);
    },
  };
}

/**
 * Env names the feed reads. GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET come from
 * the same OAuth client config Search Console and Analytics use
 * (getGoogleOAuthClientConfig), so there is no second client.
 */
async function readEnv(name: string): Promise<string | undefined> {
  if (name === "GOOGLE_CLIENT_ID" || name === "GOOGLE_CLIENT_SECRET") {
    const config = await getGoogleOAuthClientConfig();
    if (!config) return undefined;
    return name === "GOOGLE_CLIENT_ID" ? config.clientId : config.clientSecret;
  }
  return getOptionalEnvValue(name);
}

export function keywordPlannerRuntimeDeps(): KeywordPlannerServiceDeps {
  return { readEnv, cache: objectStoreFeedCache() };
}
