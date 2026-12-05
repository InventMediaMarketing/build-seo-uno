import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  getBingWebmasterStatus,
  getIndexNowFeedStatus,
} from "@/seo-uno/bing-indexnow";
import { requireProjectContext } from "@/serverFunctions/middleware";

export const getBingIndexNowStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async () => {
    const flagValue = await getOptionalEnvValue(
      "SEO_UNO_BING_INDEXNOW_ENABLED",
    );
    const apiKey = await getOptionalEnvValue("BING_WEBMASTER_API_KEY");
    return {
      bing: getBingWebmasterStatus({ flagValue, apiKey }),
      indexNow: getIndexNowFeedStatus({
        flagValue,
        // We do not probe the live site for a key file (no WordPress/DNS).
        keyFilePresent: false,
      }),
    };
  });
