import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { loadVendorUsageFromEnv } from "@/seo-uno/vendor-usage-load";

export const getVendorUsage = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(z.object({ projectId: z.string().min(1) }))
  .handler(async () => loadVendorUsageFromEnv());
