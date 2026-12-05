import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { SERPAPI_PROVIDER, SERPAPI_SOURCE, cacheKey } from "./serpapi";
import {
  VERDICT_EMPTY,
  VERDICT_FIRST_CHECK_NOTE,
  VERDICT_THIN_NOTE,
  buildVerdictLine,
  lcpSecondsFromMs,
  serpFromStoredRows,
} from "./verdict-line";
import { loadVerdictLine } from "./verdict-line-load";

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

describe("verdict line from stored fields", () => {
  it("states the #1 rank, AI Overview, and mobile LCP when those fields are stored", () => {
    expect(serp.siteOnSerp).toBe(true);
    expect(serp.organicPosition).toBe(1);
    expect(serp.aiOverviewPresent).toBe(true);
    expect(lcpSecondsFromMs(10186.420688799553)).toBe(10.2);
    const verdict = buildVerdictLine({
      serp,
      speed: {
        mobileLcpSeconds: 10.2,
        pulledAt: "2026-12-05T16:09:10.174Z",
        source:
          "Google PageSpeed Insights API v5 (lab Lighthouse + field CrUX)",
        provider: "PageSpeed Insights",
      },
    });
    expect(verdict.sentence).toBe(
      'You\'re #1 organic for "thankful vibe," and Google also shows an AI Overview for this search, and mobile load is a problem at 10.2 seconds.',
    );
    expect(verdict.thin).toBe(false);
    expect(verdict.thinNote).toBeNull();
    expect(verdict.firstCheckNote).toBe(VERDICT_FIRST_CHECK_NOTE);
    expect(verdict.sentence).not.toContain("7 days");
    expect(verdict.sentence).not.toContain("unchanged");
  });

  it("leaves a missing feed out and does not invent a rank, LCP, or comparison", () => {
    const searchOnly = buildVerdictLine({ serp, speed: null });
    expect(searchOnly.sentence).toBe(
      'You\'re #1 organic for "thankful vibe," and Google also shows an AI Overview for this search.',
    );
    expect(searchOnly.sentence).not.toContain("10.2");
    expect(searchOnly.sentence).not.toContain("sits above your link");
    expect(searchOnly.thin).toBe(true);
    expect(searchOnly.thinNote).toBe(VERDICT_THIN_NOTE);

    const empty = buildVerdictLine({ serp: null, speed: null });
    expect(empty.sentence).toBe(VERDICT_EMPTY);
    expect(empty.firstCheckNote).toBeNull();
    expect(empty.thin).toBe(false);
    expect(empty.thinNote).toBeNull();
    expect(empty.asOf).toBeNull();
    expect(empty.sourceLine).toBe("Source: none yet");

    const absent = serpFromStoredRows({
      query: "thankful vibe",
      siteHost: "thankfulvibe.com",
      rows: [
        {
          kind: "organic",
          position: 1,
          link: "https://example.com/",
          displayedLink: "example.com",
        },
      ],
      pulledAt,
      source: SERPAPI_SOURCE,
      provider: SERPAPI_PROVIDER,
    });
    expect(absent.siteOnSerp).toBe(false);
    expect(absent.organicPosition).toBeNull();
    const honest = buildVerdictLine({ serp: absent, speed: null });
    expect(honest.sentence).toContain("does not show this site");
    expect(honest.sentence).not.toContain("#1");
    expect(honest.thin).toBe(true);
    expect(honest.thinNote).toBe(VERDICT_THIN_NOTE);
  });

  it("shows the thin-data marker when only one feed contributes, and names a stored Google connection without inventing figures", () => {
    const searchOnly = buildVerdictLine({
      serp,
      speed: null,
      gsc: { connected: true, label: "https://thankfulvibe.com/" },
      ga4: { connected: true, label: "Thankful Vibe Website" },
    });
    expect(searchOnly.thin).toBe(true);
    expect(searchOnly.thinNote).toBe(VERDICT_THIN_NOTE);
    expect(searchOnly.connectionNotes).toEqual([
      "Search Console is connected for https://thankfulvibe.com/; no stored performance figures yet.",
      "Analytics is connected to Thankful Vibe Website; no stored performance figures yet.",
    ]);
    expect(searchOnly.sentence).not.toContain("click");
    expect(searchOnly.sentence).not.toContain("impression");
    const bannerSource = readFileSync(
      "src/seo-uno/verdict-line-banner.tsx",
      "utf8",
    );
    expect(bannerSource).toContain("thinNote");
    expect(bannerSource).toContain("connectionNotes");
  });
});

describe("verdict loader stays offline", () => {
  it("reads a stored SerpApi cache and never calls a vendor client", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("vendor clients must not run when building a verdict");
    });
    const key = cacheKey("google", "thankful vibe", "United States");
    const store = {
      get: vi.fn(async (name: string) =>
        name === key ? JSON.stringify({ pulledAt, rows }) : null,
      ),
      list: vi.fn(async () => ({ keys: [{ name: key }] })),
    };
    const verdict = await loadVerdictLine({
      siteHost: "www.thankfulvibe.com",
      store,
      fetch: fetchFn,
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(store.get).toHaveBeenCalled();
    expect(verdict.sentence).toBe(
      'You\'re #1 organic for "thankful vibe," and Google also shows an AI Overview for this search.',
    );
    expect(verdict.sentence).not.toContain("10.2");
    expect(verdict.asOf).toBe(pulledAt);
  });

  it("the loader source does not call a vendor endpoint", () => {
    const loader = readFileSync("src/seo-uno/verdict-line-load.ts", "utf8");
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
