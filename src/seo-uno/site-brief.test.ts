import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { memoryMozStore } from "./moz";
import { SERPAPI_PROVIDER, SERPAPI_SOURCE, cacheKey } from "./serpapi";
import { VERDICT_THIN_NOTE } from "./verdict-line";
import { VITALS_PENDING_MOZ, VITALS_SPEED_UNKNOWN } from "./vitals-tiles";
import { loadSiteBrief } from "./site-brief-load";

const pulledAt = "2026-12-05T19:39:03.720Z";
const rows = [
  {
    kind: "organic" as const,
    position: 1,
    title: "Thankful Vibe",
    link: "https://thankfulvibe.com/",
    displayedLink: "https://thankfulvibe.com",
    snippet: null,
    source: SERPAPI_SOURCE,
    provider: SERPAPI_PROVIDER,
    pulledAt,
  },
  {
    kind: "feature" as const,
    feature: "ai_overview" as const,
    title: null,
    snippet: null,
    link: null,
    source: SERPAPI_SOURCE,
    provider: SERPAPI_PROVIDER,
    pulledAt,
  },
  {
    kind: "feature" as const,
    feature: "people_also_ask" as const,
    title: "What is a thankful vibe?",
    snippet: null,
    link: null,
    source: SERPAPI_SOURCE,
    provider: SERPAPI_PROVIDER,
    pulledAt,
  },
  {
    kind: "feature" as const,
    feature: "people_also_ask" as const,
    title: "How do I get a thankful vibe?",
    snippet: null,
    link: null,
    source: SERPAPI_SOURCE,
    provider: SERPAPI_PROVIDER,
    pulledAt,
  },
];

describe("site brief from stored fields", () => {
  it("reuses the verdict and tiles, keeps AI Overview wording honest, and does not invent speed or Moz figures", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error(
        "vendor clients must not run when reading the site brief",
      );
    });
    const key = cacheKey("google", "thankful vibe", "United States");
    const store = {
      get: vi.fn(async (name: string) =>
        name === key ? JSON.stringify({ pulledAt, rows }) : null,
      ),
      list: vi.fn(async () => ({ keys: [{ name: key }] })),
    };
    const brief = await loadSiteBrief({
      siteHost: "www.thankfulvibe.com",
      store,
      mozStore: memoryMozStore(),
      usageStores: {
        now: new Date("2026-12-05T22:00:00.000Z"),
        mozStore: memoryMozStore(),
        mozCapRaw: "2500",
        serpStore: { get: async () => null },
        serpCapRaw: "250",
        dataforseoStore: { get: async () => null, put: async () => undefined },
        dataforseoCapRaw: "2",
      },
      gsc: { connected: true, label: "https://thankfulvibe.com/" },
      ga4: { connected: true, label: "Thankful Vibe Website" },
      fetch: fetchFn,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(brief.site).toBe("thankfulvibe.com");
    expect(brief.headline).toBe(
      'You\'re #1 organic for "thankful vibe," and Google also shows an AI Overview for this search.',
    );
    expect(brief.headline).not.toContain("sits above your link");
    expect(brief.headline).not.toContain("10.2");
    expect(brief.thin).toBe(true);
    expect(brief.thin_note).toBe(VERDICT_THIN_NOTE);
    expect(brief.overall_status).toBe("yellow");
    expect(brief.overall_status_reason).toBe("search_crowded");
    expect(brief.serp?.organic_position).toBe(1);
    expect(brief.serp?.organic_status).toBe("green");
    expect(brief.serp?.ai_overview_present).toBe(true);
    expect(brief.serp?.crowding).toBe("crowded");
    expect(brief.serp?.features_above_organic).toBe(1);
    expect(brief.serp?.people_also_ask_count).toBe(2);
    expect(brief.serp?.people_also_ask).toEqual([
      "What is a thankful vibe?",
      "How do I get a thankful vibe?",
    ]);
    expect(brief.serp?.geo).toBe("united states");
    expect(brief.serp?.cached).toBe(true);
    expect(brief.serp?.rerun_cost).toBe(0);
    expect(brief.speed.mobile_lcp_seconds).toBeNull();
    expect(brief.speed.mobile_performance_score).toBeNull();
    expect(brief.speed.mobile_status).toBe("unknown");
    expect(brief.vitals.speed.value).toBe("Unknown");
    expect(brief.vitals.speed.detail).toBe(VITALS_SPEED_UNKNOWN);
    expect(brief.vitals.search.value).toBe("#1, crowded");
    expect(brief.vitals.search.status).toBe("yellow");
    expect(brief.vitals.strength.value).toBe(VITALS_PENDING_MOZ);
    expect(brief.authority_moz).toBeNull();
    expect(brief.connections.gsc).toEqual({
      connected: true,
      label: "https://thankfulvibe.com/",
      figures: null,
    });
    expect(brief.connections.ga4).toEqual({
      connected: true,
      label: "Thankful Vibe Website",
      figures: null,
    });
    expect(brief.quotas.serpapi_monthly.used).toBeNull();
    expect(brief.quotas.dataforseo_daily_usd.used_usd).toBeNull();
    expect(brief.quotas.moz_monthly_rows.used).toBe(0);
    expect(brief.quotas.serpapi_monthly.bots_allowed_live_pull).toBe(false);
    expect(brief.as_of).toBe(pulledAt);
  });

  it("the loader source does not call a vendor endpoint or add a live-pull path", () => {
    const loader = readFileSync("src/seo-uno/site-brief-load.ts", "utf8");
    const builder = readFileSync("src/seo-uno/site-brief.ts", "utf8");
    const server = readFileSync("src/serverFunctions/seoUnoBrief.ts", "utf8");
    const route = readFileSync(
      "src/routes/api/seo-uno/projects/$projectId/brief.ts",
      "utf8",
    );
    for (const source of [loader, builder, server, route]) {
      expect(source).not.toContain("serpapi.com");
      expect(source).not.toContain("account.json");
      expect(source).not.toContain("api.moz.com");
      expect(source).not.toContain("runPagespeed");
      expect(source).not.toContain("pagespeedonline");
      expect(source).not.toContain("dataforseo.com");
      expect(source).not.toContain("searchconsole");
      expect(source).not.toContain("boundGlobalFetch");
      expect(source).not.toContain("bots_allowed_live_pull: true");
    }
  });
});
