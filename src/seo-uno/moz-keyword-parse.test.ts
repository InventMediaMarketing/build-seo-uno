import { describe, expect, it } from "vitest";
import {
  MOZ_LIST_LIMIT,
  MOZ_METHOD_KEYWORD_METRICS,
  MOZ_ROW_COST,
} from "./moz";
import { mozCachedView } from "./moz-cached-view";
import { mozPullButtonLabel, shouldAutoPullMozSection } from "./moz-display";
import {
  isProjectSerpRow,
  metricsRowsCharged,
  parseKeywordMetrics,
  parseKeywordSerp,
  parseKeywordSuggestions,
  officialMozErrorMessage,
  serpRowsCharged,
  suggestionRowsCharged,
} from "./moz-keyword-parse";

const metricsPayload = {
  result: {
    keyword_metrics: {
      volume: 90,
      difficulty: 12,
      organic_ctr: 40,
      priority: 22,
      intent: {
        primary_intents: ["navigational"],
        all_intents: [
          { label: "navigational", score: 0.8 },
          { label: "informational", score: 0.2 },
        ],
      },
      metadata: { collected_at: "2026-11-01T00:00:00Z" },
    },
  },
};

describe("keyword research field mapping and costs", () => {
  it("maps official metrics fields and charges only returned values", () => {
    const metrics = parseKeywordMetrics(metricsPayload);
    expect(metrics.volume).toBe(90);
    expect(metrics.difficulty).toBe(12);
    expect(metrics.organicCtr).toBe(40);
    expect(metrics.priority).toBe(22);
    expect(metrics.primaryIntents).toEqual(["navigational"]);
    expect(metrics.allIntents[0]).toEqual({
      label: "navigational",
      score: 0.8,
    });
    expect(metrics.collectedAt).toBe("2026-11-01T00:00:00Z");
    expect(metricsRowsCharged(metricsPayload)).toBe(5);
    const partial = {
      result: {
        keyword_metrics: {
          volume: 10,
          difficulty: null,
          organic_ctr: null,
          priority: 1,
          intent: null,
        },
      },
    };
    expect(metricsRowsCharged(partial)).toBe(2);
  });

  it("maps suggestions and stored SERP fields without inbound forests", () => {
    const suggestions = parseKeywordSuggestions({
      result: {
        suggestions: [
          { keyword: "thankful vibe shirts", relevance: 0.9 },
          { keyword: "thankful vibe merch", relevance: 0.7 },
        ],
      },
    });
    expect(suggestions.rows).toEqual([
      { keyword: "thankful vibe shirts", relevance: 0.9 },
      { keyword: "thankful vibe merch", relevance: 0.7 },
    ]);
    expect(
      suggestionRowsCharged(
        { result: { suggestions: suggestions.rows } },
        MOZ_LIST_LIMIT,
      ),
    ).toBe(2);

    const serp = parseKeywordSerp({
      result: {
        serp: {
          metadata: { collected_at: "2026-10-01T00:00:00Z" },
          metrics: {
            volume: 90,
            difficulty: 12,
            organic_ctr: null,
            priority: 22,
            intent: { primary_intents: ["navigational"] },
          },
          results: [
            {
              type: "regular",
              rank: 1,
              position_index: 1,
              title: "Thankful Vibe",
              url: "https://thankfulvibe.com/",
              displayed_path: "thankfulvibe.com",
              description: "Apparel",
              brand_authority: 15,
              traits: ["sitelinks"],
              sitelinks: [{ title: "Shop" }, { title: "About" }],
              url_metrics: {
                root_domain: "thankfulvibe.com",
                domain_authority: 18,
                page_authority: 24,
                pages_to_root_domain: 400,
                inbound_links: [{ source: "example.com" }],
              },
            },
          ],
        },
      },
    });
    expect(serp.collectedAt).toBe("2026-10-01T00:00:00Z");
    expect(serp.metrics.volume).toBe(90);
    expect(serp.metrics.organicCtr).toBeNull();
    expect(
      serpRowsCharged({
        result: {
          serp: {
            metrics: {
              volume: 90,
              difficulty: 12,
              organic_ctr: null,
              priority: 22,
              intent: { primary_intents: ["navigational"] },
            },
          },
        },
      }),
    ).toBe(14);
    const row = serp.rows[0];
    expect(row).toMatchObject({
      type: "regular",
      rank: 1,
      title: "Thankful Vibe",
      displayedPath: "thankfulvibe.com",
      domainAuthority: 18,
      pageAuthority: 24,
      brandAuthority: 15,
      sitelinkCount: 2,
      rootDomain: "thankfulvibe.com",
    });
    expect(row).not.toHaveProperty("pagesToRootDomain");
    expect(row).not.toHaveProperty("inboundLinks");
    expect(isProjectSerpRow(row, "thankfulvibe.com")).toBe(true);
    expect(isProjectSerpRow(row, "example.com")).toBe(false);
  });

  it("reads a cached mapped view without inventing fields", () => {
    const view = parseKeywordMetrics(
      mozCachedView("kw_metrics", {
        volume: 5,
        difficulty: null,
        organicCtr: null,
        priority: null,
        primaryIntents: [],
        allIntents: [],
        collectedAt: null,
        intentPresent: false,
      }),
    );
    expect(view.volume).toBe(5);
    expect(view.difficulty).toBeNull();
  });

  it("labels pull costs and never auto-pulls paid sections", () => {
    expect(
      mozPullButtonLabel({
        title: "keyword metrics",
        rows: MOZ_ROW_COST.kwMetrics,
        hasCache: false,
        refresh: false,
        upTo: true,
      }),
    ).toBe("Pull keyword metrics (up to 5 rows)");
    expect(
      mozPullButtonLabel({
        title: "suggestions",
        rows: MOZ_ROW_COST.kwSuggest,
        hasCache: true,
        refresh: false,
        upTo: true,
      }),
    ).toBe("Show cached suggestions (0 rows)");
    expect(
      mozPullButtonLabel({
        title: "stored SERP",
        rows: MOZ_ROW_COST.kwSerp,
        hasCache: true,
        refresh: true,
        upTo: true,
      }),
    ).toBe("Refresh stored SERP (up to 15 rows)");
    expect(shouldAutoPullMozSection({ isFree: false, hasCache: false })).toBe(
      false,
    );
    expect(MOZ_METHOD_KEYWORD_METRICS).toBe("data.keyword.metrics.fetch");
  });
});

it("surfaces the official Moz error message from a JSON-RPC HTTP 404 body", () => {
  const raw =
    'Moz HTTP 404: {"id":"abc","jsonrpc":"2.0","error":{"code":-32655,"httpStatus":404,"message":"No keyword metrics found for the provided query."}}';
  expect(officialMozErrorMessage(raw)).toBe(
    "No keyword metrics found for the provided query.",
  );
});
