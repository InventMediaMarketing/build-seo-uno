import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/seo-uno/feeds/keyword-planner/runtime", () => ({
  keywordPlannerRuntimeDeps: () => {
    throw new Error("runtime deps must be injected in tests");
  },
}));

import {
  keywordPlannerIdeasTool,
  keywordPlannerMetricsTool,
  keywordPlannerStatusTool,
  setKeywordPlannerToolDepsForTests,
} from "./keyword-planner-tools";
import { textContent } from "./tool-test-support";

// Mocked v26 JSON only. fetch is replaced so a stray live call throws.
afterEach(() => {
  setKeywordPlannerToolDepsForTests(null);
  vi.unstubAllGlobals();
});

const env = (vars: Record<string, string>) => async (n: string) => vars[n];
const FULL = {
  KEYWORD_PLANNER_LIVE_ENABLED: "1",
  GOOGLE_ADS_BASIC_ACCESS_CONFIRMED: "1",
  GOOGLE_CLIENT_ID: "id",
  GOOGLE_CLIENT_SECRET: "secret",
  GOOGLE_ADS_REFRESH_TOKEN: "refresh",
};

const mockedGoogle = async (url: string) =>
  url.includes("oauth2")
    ? new Response(JSON.stringify({ access_token: "a", expires_in: 3600 }))
    : new Response(
        JSON.stringify({
          results: [
            {
              text: "tee",
              keywordMetrics: {
                avgMonthlySearches: "500",
                competition: "LOW",
              },
            },
          ],
        }),
      );

describe("keyword planner MCP tools", () => {
  it("status shows the not-connected reason", async () => {
    setKeywordPlannerToolDepsForTests(() => ({ readEnv: env({}) }));
    const result = await keywordPlannerStatusTool.handler();
    expect(result.structuredContent).toMatchObject({
      connected: false,
      reason: "waiting for Google Ads API Basic access",
    });
    expect(textContent(result)).toContain("not connected");
  });

  it("ideas and metrics return not-connected with no rows and no network call", async () => {
    const blocked = vi.fn(() => {
      throw new Error("live call");
    });
    vi.stubGlobal("fetch", blocked);
    setKeywordPlannerToolDepsForTests(() => ({ readEnv: env({}) }));
    const ideas = await keywordPlannerIdeasTool.handler({ keywords: ["tee"] });
    const metrics = await keywordPlannerMetricsTool.handler({
      keywords: ["tee"],
    });
    for (const r of [ideas, metrics]) {
      expect(r.structuredContent).toMatchObject({
        connected: false,
        rows: [],
        provider: "Google Ads API (Keyword Planner)",
      });
      expect(textContent(r)).toContain(
        "waiting for Google Ads API Basic access",
      );
    }
    expect(blocked).not.toHaveBeenCalled();
  });

  it("returns rows with source, provider and pulled_at when connected (mocked)", async () => {
    setKeywordPlannerToolDepsForTests(() => ({
      readEnv: env(FULL),
      fetchImpl: mockedGoogle,
      sleep: async () => {},
      now: () => new Date("2026-12-04T22:00:00Z"),
    }));
    const r = await keywordPlannerMetricsTool.handler({ keywords: ["tee"] });
    const rows = (
      r.structuredContent as { rows: Array<Record<string, unknown>> }
    ).rows;
    expect(rows[0]).toMatchObject({
      keyword: "tee",
      avg_monthly_searches: 500,
      provider: "Google Ads API (Keyword Planner)",
      pulled_at: "2026-12-04T22:00:00.000Z",
    });
    expect(textContent(r)).toContain("approximate");
  });

  it("reports invalid input without calling Google", async () => {
    setKeywordPlannerToolDepsForTests(() => ({ readEnv: env(FULL) }));
    const r = await keywordPlannerIdeasTool.handler({});
    expect(r.structuredContent).toMatchObject({
      reason_code: "invalid_request",
      rows: [],
    });
  });
});
