import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  KWE_MAX_KEYWORDS,
  KWE_NOT_CONNECTED,
  KWE_PROVIDER,
  fetchKeywordsEverywhere,
  type KweResult,
} from "@/seo-uno/keywords-everywhere";
import { requireProjectContext } from "@/serverFunctions/middleware";

const lookupSchema = z.object({
  projectId: z.string().min(1),
  keywords: z.array(z.string().max(80)).max(KWE_MAX_KEYWORDS),
});

/** True when KEYWORDS_EVERYWHERE_API_KEY is set. Never returns the key. */
export const getKeywordsEverywhereStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async () => {
    const key =
      (await getOptionalEnvValue("KEYWORDS_EVERYWHERE_API_KEY")) ?? "";
    return {
      connected: key.trim().length > 0,
      provider: KWE_PROVIDER,
      reason: key.trim().length > 0 ? null : KWE_NOT_CONNECTED,
    };
  });

export const lookupKeywordsEverywhere = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(lookupSchema)
  .handler(async ({ data }): Promise<KweResult | { error: string }> => {
    const key = await getOptionalEnvValue("KEYWORDS_EVERYWHERE_API_KEY");
    try {
      return await fetchKeywordsEverywhere(data.keywords, { apiKey: key });
    } catch (error) {
      return {
        error:
          error instanceof Error
            ? error.message
            : "Keywords Everywhere request failed",
      };
    }
  });
