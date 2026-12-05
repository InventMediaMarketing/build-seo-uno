import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  getMozConnectionStatus,
  parseMinIntervalMs,
  parseMonthlyRowCap,
} from "@/seo-uno/moz";
import { requireProjectContext } from "@/serverFunctions/middleware";

export const getMozStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async () => {
    const flagValue = await getOptionalEnvValue("SEO_UNO_MOZ_ENABLED");
    // Read only whether a token exists. Never return or log the value.
    const token = await getOptionalEnvValue("MOZ_API_TOKEN");
    const capRaw = await getOptionalEnvValue("MOZ_MONTHLY_ROW_CAP");
    const intervalRaw = await getOptionalEnvValue("MOZ_MIN_INTERVAL_MS");
    const status = getMozConnectionStatus({
      flagValue,
      token,
    });
    return {
      ...status,
      // hasToken is a boolean only.
      monthlyRowCap: parseMonthlyRowCap(capRaw),
      minIntervalMs: parseMinIntervalMs(intervalRaw),
    };
  });
