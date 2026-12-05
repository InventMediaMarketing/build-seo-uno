import { beforeEach, describe, expect, it } from "vitest";
import {
  KeywordPlannerApiError,
  generateKeywordHistoricalMetrics,
  generateKeywordIdeas,
  resetRateLimiterForTests,
} from "./client";
import {
  ENV_OBJ,
  IDEAS_PAGE_1,
  IDEAS_PAGE_2,
  asRecord,
  blockLiveFetch,
  clock,
  fakeGoogle,
  noSleep,
} from "./test-support";

const failingTokenRefresh = async () =>
  new Response(
    JSON.stringify({ error: "invalid_grant", detail: "test-refresh-token" }),
    { status: 400 },
  );

// Mocked v26 JSON only. blockLiveFetch makes any real fetch throw.
beforeEach(() => {
  resetRateLimiterForTests();
  blockLiveFetch();
});

describe("generateKeywordIdeas (mocked v26 JSON)", () => {
  it("posts the v26 REST body and tags every row with source/provider/pulled_at", async () => {
    const c = clock();
    const f = fakeGoogle([
      () => ({ json: { results: IDEAS_PAGE_2.results, totalSize: "1" } }),
    ]);
    const page = await generateKeywordIdeas(
      ENV_OBJ,
      {
        seed: { keywords: ["Design Your Own Shirt", "design your own shirt"] },
        targeting: {
          language: "languageConstants/1000",
          geoTargetConstants: ["geoTargetConstants/2840"],
          network: "GOOGLE_SEARCH",
        },
        pageSize: 50,
      },
      { fetchImpl: f.fetchImpl, now: c.now, sleep: c.sleep },
    );
    const call = f.ads()[0];
    expect(call.url).toBe(
      "https://googleads.googleapis.com/v26/customers/9160242749:generateKeywordIdeas",
    );
    expect(call.init?.method).toBe("POST");
    expect(call.body).toEqual({
      language: "languageConstants/1000",
      geoTargetConstants: ["geoTargetConstants/2840"],
      keywordPlanNetwork: "GOOGLE_SEARCH",
      pageSize: 50,
      keywordSeed: { keywords: ["design your own shirt"] },
    });
    expect(call.headers.Authorization).toBe("Bearer mock-access");
    // The developer token is optional/ignored since Sep 9 2026: not sent unless provided.
    expect(call.headers["developer-token"]).toBeUndefined();
    expect(call.headers["login-customer-id"]).toBeUndefined();
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0]).toMatchObject({
      keyword: "design your own shirt",
      avg_monthly_searches: 9900,
      volume_label: "approximate",
      provider: "Google Ads API (Keyword Planner)",
      source: "Google Ads API v26 KeywordPlanIdeaService.GenerateKeywordIdeas",
      pulled_at: "2026-12-04T22:00:00.000Z",
    });
  });

  it("supports url, keyword+url and site seeds", async () => {
    const f = fakeGoogle([() => ({ json: { results: [] } })]);
    const deps = { fetchImpl: f.fetchImpl, sleep: noSleep };
    const url = "https://thankfulvibe.com";
    await generateKeywordIdeas(ENV_OBJ, { seed: { url } }, deps);
    await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["tee"], url } },
      deps,
    );
    await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { site: "www.thankfulvibe.com" } },
      deps,
    );
    const bodies = f.ads().map((c) => c.body);
    expect(bodies[0].urlSeed).toEqual({ url });
    expect(bodies[1].keywordAndUrlSeed).toEqual({ url, keywords: ["tee"] });
    expect(bodies[2].siteSeed).toEqual({ site: "www.thankfulvibe.com" });
  });

  it("never invents a volume: missing metrics stay null", async () => {
    const f = fakeGoogle([() => ({ json: IDEAS_PAGE_1 })]);
    const page = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["tee"] } },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    const [known, unknown] = page.rows;
    expect(known.avg_monthly_searches).toBe(135_000);
    expect(known.competition_index).toBe(88);
    expect(known.monthly_search_volumes).toEqual([
      { year: 2026, month: "NOVEMBER", monthly_searches: 150_000 },
    ]);
    expect(unknown.avg_monthly_searches).toBeNull();
    expect(unknown.competition).toBeNull();
    expect(unknown.low_top_of_page_bid_micros).toBeNull();
    expect(unknown.monthly_search_volumes).toEqual([]);
  });

  it("returns next_page_token by default (one page)", async () => {
    const f = fakeGoogle([() => ({ json: IDEAS_PAGE_1 })]);
    const first = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["tee"] }, pageSize: 2 },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    expect(first.pages_fetched).toBe(1);
    expect(first.next_page_token).toBe("tok-2");
    expect(first.total_size).toBe(3);
    expect(f.ads()).toHaveLength(1);
  });

  it("follows next_page_token with identical request fields", async () => {
    const f = fakeGoogle([
      () => ({ json: IDEAS_PAGE_1 }),
      () => ({ json: IDEAS_PAGE_2 }),
    ]);
    const all = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["tee"] }, pageSize: 2, maxPages: 3 },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    expect(all.pages_fetched).toBe(2);
    expect(all.rows.map((r) => r.keyword)).toEqual([
      "custom t shirts",
      "obscure phrase",
      "design your own shirt",
    ]);
    expect(all.next_page_token).toBeNull();
    const [b1, b2] = f.ads().map((x) => x.body);
    expect(b1.pageToken).toBeUndefined();
    expect(b2.pageToken).toBe("tok-2");
    const { pageToken: _token, ...rest } = b2;
    expect(rest).toEqual(b1);
  });

  it("resumes from a caller-supplied page token", async () => {
    const f = fakeGoogle([() => ({ json: IDEAS_PAGE_2 })]);
    const page = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["tee"] }, pageToken: "tok-2" },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    expect(f.ads()[0].body.pageToken).toBe("tok-2");
    expect(page.rows).toHaveLength(1);
  });

  it("caps pages followed at 5 even if Google keeps returning a token", async () => {
    const f = fakeGoogle([
      () => ({ json: { results: [], nextPageToken: "more" } }),
    ]);
    const page = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["tee"] }, maxPages: 99 },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    expect(page.pages_fetched).toBe(5);
    expect(page.next_page_token).toBe("more");
  });
});

describe("generateKeywordHistoricalMetrics (mocked v26 JSON)", () => {
  it("posts keywords and maps keywordMetrics", async () => {
    const f = fakeGoogle([
      () => ({
        json: {
          results: [
            {
              text: "mars cruise",
              closeVariants: ["mars cruises"],
              keywordMetrics: {
                avgMonthlySearches: "1000",
                competition: "LOW",
                competitionIndex: "12",
                lowTopOfPageBidMicros: "500000",
                highTopOfPageBidMicros: "900000",
                averageCpcMicros: "700000",
              },
            },
            { text: "no data kw", keywordMetrics: {} },
          ],
        },
      }),
    ]);
    const out = await generateKeywordHistoricalMetrics(
      ENV_OBJ,
      {
        keywords: ["Mars cruise", "no data kw"],
        targeting: { language: "languageConstants/1000" },
        includeAverageCpc: true,
      },
      {
        fetchImpl: f.fetchImpl,
        sleep: noSleep,
        now: () => new Date("2026-12-04T22:00:00Z"),
      },
    );
    const call = f.ads()[0];
    expect(call.url).toBe(
      "https://googleads.googleapis.com/v26/customers/9160242749:generateKeywordHistoricalMetrics",
    );
    expect(call.body).toEqual({
      language: "languageConstants/1000",
      keywords: ["mars cruise", "no data kw"],
      historicalMetricsOptions: { includeAverageCpc: true },
    });
    expect(out.rows[0]).toMatchObject({
      keyword: "mars cruise",
      avg_monthly_searches: 1000,
      competition: "LOW",
      average_cpc_micros: 700_000,
      source:
        "Google Ads API v26 KeywordPlanIdeaService.GenerateKeywordHistoricalMetrics",
      provider: "Google Ads API (Keyword Planner)",
      pulled_at: "2026-12-04T22:00:00.000Z",
    });
    expect(out.rows[1].avg_monthly_searches).toBeNull();
  });

  it("splits more than 10,000 keywords into several requests", async () => {
    const f = fakeGoogle([() => ({ json: { results: [] } })]);
    const keywords = Array.from({ length: 10_001 }, (_, i) => `kw ${i}`);
    const out = await generateKeywordHistoricalMetrics(
      ENV_OBJ,
      { keywords },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    expect(out.requests).toBe(2);
    const sizes = f.ads().map((c) => {
      const kws = asRecord(c.body).keywords;
      return Array.isArray(kws) ? kws.length : -1;
    });
    expect(sizes).toEqual([10_000, 1]);
  });
});

describe("1 QPS per customer, headers and errors", () => {
  it("spaces two calls for the same customer by 1 second", async () => {
    const c = clock();
    const f = fakeGoogle([() => ({ json: { results: [] } })]);
    const slept: number[] = [];
    const deps = {
      fetchImpl: f.fetchImpl,
      now: c.now,
      sleep: async (ms: number) => {
        slept.push(ms);
        c.advance(ms);
      },
    };
    await generateKeywordHistoricalMetrics(ENV_OBJ, { keywords: ["a"] }, deps);
    await generateKeywordHistoricalMetrics(ENV_OBJ, { keywords: ["b"] }, deps);
    expect(slept).toEqual([1000]);
  });

  it("sends developer-token only if configured (optional since Sep 9 2026)", async () => {
    const f = fakeGoogle([() => ({ json: { results: [] } })]);
    await generateKeywordHistoricalMetrics(
      {
        ...ENV_OBJ,
        developerToken: "DUMMY-TOKEN",
        loginCustomerId: "1112223334",
      },
      { keywords: ["a"] },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    );
    const { headers } = f.ads()[0];
    expect(headers["developer-token"]).toBe("DUMMY-TOKEN");
    expect(headers["login-customer-id"]).toBe("1112223334");
  });

  it("maps RESOURCE_EXHAUSTED to rate_limited", async () => {
    const f = fakeGoogle([
      () => ({
        status: 429,
        json: {
          error: {
            code: 429,
            status: "RESOURCE_EXHAUSTED",
            message: "Too many requests.",
          },
        },
      }),
    ]);
    await expect(
      generateKeywordHistoricalMetrics(
        ENV_OBJ,
        { keywords: ["a"] },
        { fetchImpl: f.fetchImpl, sleep: noSleep },
      ),
    ).rejects.toMatchObject({
      name: "KeywordPlannerApiError",
      code: "rate_limited",
      httpStatus: 429,
      requestId: "req-123",
    });
  });

  it("explains a 403 as a possible missing Basic access", async () => {
    const f = fakeGoogle([
      () => ({
        status: 403,
        json: {
          error: {
            code: 403,
            status: "PERMISSION_DENIED",
            message: "The caller does not have permission",
          },
        },
      }),
    ]);
    const err = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["a"] } },
      { fetchImpl: f.fetchImpl, sleep: noSleep },
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KeywordPlannerApiError);
    expect(err).toMatchObject({ code: "access_denied" });
    expect(err instanceof Error ? err.message : "").toContain("Basic access");
  });

  it("does not leak secrets when the token refresh fails", async () => {
    const err = await generateKeywordIdeas(
      ENV_OBJ,
      { seed: { keywords: ["a"] } },
      { fetchImpl: failingTokenRefresh, sleep: noSleep },
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "token_refresh_failed" });
    const message = err instanceof Error ? err.message : "";
    expect(message).not.toContain("test-refresh-token");
    expect(message).not.toContain("test-client-secret");
  });
});
