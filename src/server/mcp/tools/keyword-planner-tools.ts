// seo.uno fork: MCP face of the Keyword Planner (Google Ads API) feed. New
// file; server.ts only imports and registers these three tools. They call the
// same service as the dashboard view and /api/v1/feeds/keyword-planner/*, so
// the not-connected state and the source/provider/pulled_at fields match.
import { z } from "zod";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { formatMcpTable, type McpTableColumn } from "@/server/mcp/table";
import { KeywordPlannerApiError } from "@/seo-uno/feeds/keyword-planner/client";
import { KEYWORD_PLANNER_FEED_NAME } from "@/seo-uno/feeds/keyword-planner/config";
import { keywordPlannerRuntimeDeps } from "@/seo-uno/feeds/keyword-planner/runtime";
import {
  ideasInputSchema,
  ideasInputShape,
  metricsInputSchema,
  metricsInputShape,
  toIdeasInput,
  toMetricsInput,
} from "@/seo-uno/feeds/keyword-planner/schemas";
import {
  getKeywordIdeas,
  getKeywordMetrics,
  getKeywordPlannerStatus,
  type KeywordPlannerResult,
  type KeywordPlannerServiceDeps,
} from "@/seo-uno/feeds/keyword-planner/service";
import type { KeywordPlannerRow } from "@/seo-uno/feeds/keyword-planner/client";

const annotations = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: true,
  destructiveHint: false,
} as const;

const rowSchema = z.looseObject({
  keyword: z.string(),
  avg_monthly_searches: z.number().nullable(),
  source: z.string(),
  provider: z.string(),
  pulled_at: z.string(),
});

const resultSchema = z.looseObject({
  feed: z.string(),
  connected: z.boolean(),
  reason: z.string().nullish(),
  reason_code: z.string().nullish(),
  provider: z.string(),
  source: z.string().nullish(),
  pulled_at: z.string().nullable().optional(),
  rows: z.array(rowSchema),
  ...optionalMetaOutputSchema,
});

const COLUMNS: McpTableColumn<KeywordPlannerRow>[] = [
  { header: "keyword", value: (r) => r.keyword },
  {
    header: "avg monthly searches (approx.)",
    value: (r) => r.avg_monthly_searches,
  },
  { header: "competition", value: (r) => r.competition },
  { header: "index", value: (r) => r.competition_index },
  {
    header: "low bid",
    value: (r) =>
      r.low_top_of_page_bid_micros == null
        ? null
        : r.low_top_of_page_bid_micros / 1e6,
  },
  {
    header: "high bid",
    value: (r) =>
      r.high_top_of_page_bid_micros == null
        ? null
        : r.high_top_of_page_bid_micros / 1e6,
  },
];

function render(result: KeywordPlannerResult): string {
  if (!result.connected) {
    return `${KEYWORD_PLANNER_FEED_NAME} is not connected: ${result.reason}. No Google Ads API call was made and no volumes are available. (Keywords Everywhere is the fallback volume source.)`;
  }
  const head = `${KEYWORD_PLANNER_FEED_NAME}\nsource: ${result.source}\nprovider: ${result.provider}\npulled_at: ${result.pulled_at}${result.cached ? " (cached, 30-day TTL)" : ""}\n${result.volume_note}`;
  if (result.rows.length === 0) return `${head}\nNo rows returned.`;
  const more = result.next_page_token
    ? `\nMore pages available: pass pageToken ${result.next_page_token}`
    : "";
  return `${head}\n${formatMcpTable(result.rows, COLUMNS)}${more}`;
}

function failure(error: unknown) {
  if (error instanceof KeywordPlannerApiError) {
    return mcpResponse({
      text: `${KEYWORD_PLANNER_FEED_NAME} request failed (${error.code}): ${error.message}`,
      structuredContent: {
        feed: "keyword-planner",
        connected: true,
        reason: error.message,
        reason_code: error.code,
        provider: "Google Ads API (Keyword Planner)",
        rows: [],
      },
    });
  }
  throw error;
}

// `deps` is overridable so tests can inject fakes; production uses the runtime.
let depsFactory: () => KeywordPlannerServiceDeps = keywordPlannerRuntimeDeps;
export function setKeywordPlannerToolDepsForTests(
  factory: (() => KeywordPlannerServiceDeps) | null,
) {
  depsFactory = factory ?? keywordPlannerRuntimeDeps;
}

export const keywordPlannerStatusTool = {
  name: "keyword_planner_status",
  config: {
    title: "Keyword Planner status",
    description:
      "Show whether the Keyword Planner (Google Ads API) feed is connected and, if not, why (for example waiting for Google Ads API Basic access, or OAuth not configured). Makes no Google Ads call. Uses no credits.",
    inputSchema: {} as Record<string, never>,
    outputSchema: z.looseObject({
      feed: z.string(),
      connected: z.boolean(),
      reason: z.string().nullable(),
      reason_code: z.string().nullable(),
      reasons: z.array(
        z.looseObject({ code: z.string(), message: z.string() }),
      ),
      ...optionalMetaOutputSchema,
    }),
    annotations: { ...annotations, openWorldHint: false },
  },
  handler: async () => {
    const status = await getKeywordPlannerStatus(depsFactory());
    return mcpResponse({
      text: status.connected
        ? `${KEYWORD_PLANNER_FEED_NAME} is connected. Limits: 1 request/second per customer ID, 15,000 operations/day at Basic, 30-day cache.`
        : `${KEYWORD_PLANNER_FEED_NAME} is not connected: ${status.reason}`,
      structuredContent: { ...status },
    });
  },
};

export const keywordPlannerIdeasTool = {
  name: "keyword_planner_ideas",
  config: {
    title: "Keyword Planner ideas",
    description:
      "Keyword ideas with approximate monthly search volume from the Google Ads API Keyword Planner (GenerateKeywordIdeas). Seed with 1-20 keywords, a url, or a site. Returns not-connected with a reason until Basic access and secrets exist. Volumes are approximate and shown exactly as Google returns them. 1 request/second per customer; results cached 30 days.",
    inputSchema: ideasInputShape,
    outputSchema: resultSchema.extend({
      next_page_token: z.string().nullish(),
    }),
    annotations,
  },
  handler: async (args: unknown) => {
    const parsed = ideasInputSchema.safeParse(args);
    if (!parsed.success) {
      return mcpResponse({
        text: parsed.error.issues.map((i) => i.message).join("; "),
        structuredContent: {
          feed: "keyword-planner",
          connected: false,
          reason: parsed.error.issues.map((i) => i.message).join("; "),
          reason_code: "invalid_request",
          provider: "Google Ads API (Keyword Planner)",
          rows: [],
        },
      });
    }
    try {
      const result = await getKeywordIdeas(
        toIdeasInput(parsed.data),
        depsFactory(),
      );
      return mcpResponse({
        text: render(result),
        structuredContent: { ...result },
      });
    } catch (error) {
      return failure(error);
    }
  },
};

export const keywordPlannerMetricsTool = {
  name: "keyword_planner_metrics",
  config: {
    title: "Keyword Planner historical metrics",
    description:
      "Approximate monthly search volume, competition and top-of-page bids for a keyword list from the Google Ads API Keyword Planner (GenerateKeywordHistoricalMetrics, up to 10,000 keywords). Returns not-connected with a reason until Basic access and secrets exist. Volumes are approximate; null means Google returned none. 1 request/second per customer; cached 30 days.",
    inputSchema: metricsInputShape,
    outputSchema: resultSchema,
    annotations,
  },
  handler: async (args: unknown) => {
    const parsed = metricsInputSchema.safeParse(args);
    if (!parsed.success) {
      return mcpResponse({
        text: parsed.error.issues.map((i) => i.message).join("; "),
        structuredContent: {
          feed: "keyword-planner",
          connected: false,
          reason: parsed.error.issues.map((i) => i.message).join("; "),
          reason_code: "invalid_request",
          provider: "Google Ads API (Keyword Planner)",
          rows: [],
        },
      });
    }
    try {
      const result = await getKeywordMetrics(
        toMetricsInput(parsed.data),
        depsFactory(),
      );
      return mcpResponse({
        text: render(result),
        structuredContent: { ...result },
      });
    } catch (error) {
      return failure(error);
    }
  },
};
