import { z } from "zod";
import {
  KEYWORD_PLANNER_MAX_METRICS_KEYWORDS,
  KEYWORD_PLANNER_MAX_PAGES,
  KEYWORD_PLANNER_MAX_PAGE_SIZE,
  KEYWORD_PLANNER_MAX_SEED_KEYWORDS,
} from "./config";
import type { KeywordIdeasInput, KeywordMetricsInput } from "./service";

const keywordText = z.string().trim().min(1).max(80);

const targetingShape = {
  language: z
    .string()
    .regex(/^languageConstants\/\d+$/)
    .optional()
    .describe("Language constant, e.g. languageConstants/1000 (English)."),
  geoTargetConstants: z
    .array(z.string().regex(/^geoTargetConstants\/\d+$/))
    .max(10)
    .optional()
    .describe("Up to 10 geo constants, e.g. geoTargetConstants/2840 (US)."),
  network: z.enum(["GOOGLE_SEARCH", "GOOGLE_SEARCH_AND_PARTNERS"]).optional(),
} as const;

export const ideasInputShape = {
  keywords: z
    .array(keywordText)
    .max(KEYWORD_PLANNER_MAX_SEED_KEYWORDS)
    .optional()
    .describe("1 to 20 seed keywords."),
  url: z.string().url().max(2048).optional().describe("Seed page URL."),
  site: z
    .string()
    .trim()
    .min(3)
    .max(253)
    .optional()
    .describe(
      "Seed site domain, e.g. www.example.com. Cannot combine with keywords or url.",
    ),
  ...targetingShape,
  pageSize: z
    .number()
    .int()
    .min(1)
    .max(KEYWORD_PLANNER_MAX_PAGE_SIZE)
    .optional(),
  pageToken: z.string().max(4096).optional(),
  maxPages: z
    .number()
    .int()
    .min(1)
    .max(KEYWORD_PLANNER_MAX_PAGES)
    .optional()
    .describe(
      "Pages to follow in one call (1 request per second each). Default 1.",
    ),
} as const;

export const ideasInputSchema = z
  .object(ideasInputShape)
  .superRefine((v, ctx) => {
    const hasKw = (v.keywords?.length ?? 0) > 0;
    if (v.site && (hasKw || v.url)) {
      ctx.addIssue({
        code: "custom",
        message: "site cannot be combined with keywords or url.",
      });
    } else if (!v.site && !hasKw && !v.url) {
      ctx.addIssue({
        code: "custom",
        message: "Provide keywords (1 to 20), a url, or a site.",
      });
    }
  });

export const metricsInputShape = {
  keywords: z
    .array(keywordText)
    .min(1)
    .max(KEYWORD_PLANNER_MAX_METRICS_KEYWORDS),
  ...targetingShape,
  includeAverageCpc: z.boolean().optional(),
} as const;

export const metricsInputSchema = z.object(metricsInputShape);

type IdeasParsed = z.infer<typeof ideasInputSchema>;
type MetricsParsed = z.infer<typeof metricsInputSchema>;

function targetingOf(v: {
  language?: string;
  geoTargetConstants?: string[];
  network?: "GOOGLE_SEARCH" | "GOOGLE_SEARCH_AND_PARTNERS";
}) {
  return {
    language: v.language,
    geoTargetConstants: v.geoTargetConstants,
    network: v.network,
  };
}

export function toIdeasInput(v: IdeasParsed): KeywordIdeasInput {
  const keywords = v.keywords ?? [];
  const seed = v.site
    ? { site: v.site }
    : v.url && keywords.length > 0
      ? { keywords, url: v.url }
      : v.url
        ? { url: v.url }
        : { keywords };
  return {
    seed,
    targeting: targetingOf(v),
    pageSize: v.pageSize,
    pageToken: v.pageToken ?? null,
    maxPages: v.maxPages,
  };
}

export function toMetricsInput(v: MetricsParsed): KeywordMetricsInput {
  return {
    keywords: v.keywords,
    targeting: targetingOf(v),
    includeAverageCpc: v.includeAverageCpc,
  };
}
