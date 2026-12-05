import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { SERPAPI_PROVIDER, SERPAPI_SOURCE, cacheKey } from "./serpapi";
import { memoryMozStore } from "./moz";
import { serpFromStoredRows } from "./verdict-line";
import { loadVitalsTiles } from "./vitals-tiles-load";
import {
  VITALS_PENDING_MOZ,
  VITALS_SPEED_UNKNOWN,
  buildVitalsTiles,
  searchAppearanceTone,
  spamTone,
} from "./vitals-tiles";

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
];

const serp = serpFromStoredRows({
  query: "thankful vibe",
  location: "United States",
  siteHost: "thankfulvibe.com",
  rows,
  pulledAt,
  source: SERPAPI_SOURCE,
  provider: SERPAPI_PROVIDER,
});

describe("vitals tiles from stored fields", () => {
  it("uses stored search appearance, leaves PageSpeed and Moz unknown or pending, and never invents 10.2s", () => {
    expect(serp.featuresAboveCount).toBe(1);
    expect(searchAppearanceTone(serp)).toBe("yellow");
    const tiles = buildVitalsTiles({ serp, speed: null, moz: null });
    expect(tiles.search.value).toBe("#1, crowded");
    expect(tiles.search.tone).toBe("yellow");
    expect(tiles.search.detail).toContain("AI Overview");
    expect(tiles.search.asOf).toBe(pulledAt);
    expect(tiles.speed.value).toBe("Unknown");
    expect(tiles.speed.tone).toBe("unknown");
    expect(tiles.speed.detail).toBe(VITALS_SPEED_UNKNOWN);
    expect(tiles.speed.value).not.toContain("10.2");
    expect(tiles.strength.value).toBe(VITALS_PENDING_MOZ);
    expect(tiles.strength.tone).toBe("pending");
    expect(tiles.spam.value).toBe(VITALS_PENDING_MOZ);
    expect(tiles.spam.tone).toBe("pending");
  });

  it("does not color raw Domain Authority and colors spam from the stored score", () => {
    const tiles = buildVitalsTiles({
      serp,
      speed: {
        mobileLcpSeconds: 2.1,
        pulledAt,
        source: "stored PSI",
        provider: "PageSpeed Insights",
      },
      moz: {
        domainAuthority: 12,
        spamScore: 3,
        pulledAt,
        source: "stored Moz site metrics",
        provider: "Moz",
      },
    });
    expect(tiles.speed.tone).toBe("green");
    expect(tiles.speed.value).toBe("2.1 seconds");
    expect(tiles.strength.value).toBe("Domain Authority 12");
    expect(tiles.strength.tone).toBe("neutral");
    expect(tiles.spam.value).toBe("3");
    expect(tiles.spam.tone).toBe("green");
    expect(spamTone(11)).toBe("yellow");
    expect(spamTone(30)).toBe("yellow");
    expect(spamTone(31)).toBe("red");
  });

  it("treats two or more typical above-the-fold features as buried, and does not count PAA", () => {
    const buried = serpFromStoredRows({
      query: "thankful vibe",
      siteHost: "thankfulvibe.com",
      rows: [
        ...rows,
        { kind: "feature", feature: "featured_snippet" },
        { kind: "feature", feature: "people_also_ask" },
      ],
      pulledAt,
      source: SERPAPI_SOURCE,
      provider: SERPAPI_PROVIDER,
    });
    expect(buried.featuresAboveCount).toBe(2);
    const tiles = buildVitalsTiles({ serp: buried, speed: null, moz: null });
    expect(tiles.search.tone).toBe("red");
    expect(tiles.search.value).toBe("#1, buried");
  });
});

describe("vitals tile loader stays offline", () => {
  it("reads stored SerpApi and Moz caches and never calls a vendor client", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("vendor clients must not run when rendering tiles");
    });
    const key = cacheKey("google", "thankful vibe", "United States");
    const store = {
      get: vi.fn(async (name: string) =>
        name === key ? JSON.stringify({ pulledAt, rows }) : null,
      ),
      list: vi.fn(async () => ({ keys: [{ name: key }] })),
    };
    const tiles = await loadVitalsTiles({
      siteHost: "thankfulvibe.com",
      store,
      mozStore: memoryMozStore(),
      fetch: fetchFn,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(tiles.search.value).toBe("#1, crowded");
    expect(tiles.search.tone).toBe("yellow");
    expect(tiles.speed.detail).toBe(VITALS_SPEED_UNKNOWN);
    expect(tiles.strength.value).toBe(VITALS_PENDING_MOZ);
    expect(tiles.spam.value).toBe(VITALS_PENDING_MOZ);
  });

  it("the loader source does not call a vendor endpoint", () => {
    const loader = readFileSync("src/seo-uno/vitals-tiles-load.ts", "utf8");
    const server = readFileSync("src/serverFunctions/seoUnoVerdict.ts", "utf8");
    for (const source of [loader, server]) {
      expect(source).not.toContain("serpapi.com");
      expect(source).not.toContain("account.json");
      expect(source).not.toContain("api.moz.com");
      expect(source).not.toContain("runPagespeed");
      expect(source).not.toContain("pagespeedonline");
      expect(source).not.toContain("dataforseo.com");
      expect(source).not.toContain("searchconsole");
      expect(source).not.toContain("boundGlobalFetch");
    }
  });
});
