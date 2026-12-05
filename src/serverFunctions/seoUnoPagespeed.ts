import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  PSI_STRATEGIES,
  fetchPagespeed,
  normalizePsiUrl,
  type PsiResult,
} from "@/seo-uno/pagespeed";
import { ProjectRepository } from "@/server/features/projects/repositories/ProjectRepository";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import { requireProjectContext } from "@/serverFunctions/middleware";

const runSchema = z.object({
  projectId: z.string().min(1),
  url: z.string().max(2048).optional(),
  strategy: z.enum(PSI_STRATEGIES).optional(),
});

function defaultUrlFromDomain(
  domain: string | null | undefined,
): string | null {
  if (!domain) return null;
  return normalizePsiUrl(domain);
}

/**
 * Run a PageSpeed Insights (+ CrUX) pull for one URL and strategy.
 * Uses Worker secret PSI_API_KEY when set, otherwise keyless.
 * Sequential on the client when both mobile and desktop are requested so
 * we do not flood the API. Never invents metrics. The key is never returned.
 */
export const runPagespeed = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(runSchema)
  .handler(
    async ({ data, context }): Promise<PsiResult | { error: string }> => {
      const strategy = data.strategy ?? "mobile";
      let url = data.url?.trim() ? data.url : null;
      if (!url) {
        const project = await ProjectRepository.getProjectById(
          context.projectId,
        );
        url = defaultUrlFromDomain(project?.domain ?? null);
      }
      if (!url) {
        return { error: "Enter a public http(s) URL to test." };
      }
      const apiKey = await getOptionalEnvValue("PSI_API_KEY");
      return fetchPagespeed(url, strategy, { apiKey });
    },
  );
