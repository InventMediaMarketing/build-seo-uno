import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { KeywordPlannerApiError } from "@/seo-uno/feeds/keyword-planner/client";
import { keywordPlannerRuntimeDeps } from "@/seo-uno/feeds/keyword-planner/runtime";
import {
  ideasInputSchema,
  metricsInputSchema,
  toIdeasInput,
  toMetricsInput,
} from "@/seo-uno/feeds/keyword-planner/schemas";
import {
  getKeywordIdeas,
  getKeywordMetrics,
  getKeywordPlannerStatus,
  type KeywordPlannerResult,
} from "@/seo-uno/feeds/keyword-planner/service";
import { requireProjectContext } from "@/serverFunctions/middleware";

const projectOnly = z.object({ projectId: z.string().min(1) });

type FeedError = { error: string; error_code: string };

function toFeedError(error: unknown): FeedError {
  if (error instanceof KeywordPlannerApiError) {
    return { error: error.message, error_code: error.code };
  }
  return {
    error: "Keyword Planner request failed",
    error_code: "internal_error",
  };
}

/** Connected state and reasons. Makes no Google Ads call. */
export const getKeywordPlannerFeedStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly)
  .handler(async () => getKeywordPlannerStatus(keywordPlannerRuntimeDeps()));

export const lookupKeywordPlannerIdeas = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly.extend({ input: ideasInputSchema }))
  .handler(async ({ data }): Promise<KeywordPlannerResult | FeedError> => {
    try {
      return await getKeywordIdeas(
        toIdeasInput(data.input),
        keywordPlannerRuntimeDeps(),
      );
    } catch (error) {
      return toFeedError(error);
    }
  });

export const lookupKeywordPlannerMetrics = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectOnly.extend({ input: metricsInputSchema }))
  .handler(async ({ data }): Promise<KeywordPlannerResult | FeedError> => {
    try {
      return await getKeywordMetrics(
        toMetricsInput(data.input),
        keywordPlannerRuntimeDeps(),
      );
    } catch (error) {
      return toFeedError(error);
    }
  });
