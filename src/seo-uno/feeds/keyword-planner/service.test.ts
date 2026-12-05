import { beforeEach, describe, expect, it } from "vitest";
import { KEYWORD_PLANNER_CACHE_TTL_MS } from "./config";
import { resetRateLimiterForTests } from "./client";
import {
  getKeywordIdeas,
  getKeywordMetrics,
  type FeedCache,
  type KeywordPlannerServiceDeps,
} from "./service";
import {
  ENV_FULL,
  IDEAS_PAGE_2,
  blockLiveFetch,
  clock,
  fakeGoogle,
  noSleep,
  reader,
} from "./test-support";

beforeEach(() => {
  resetRateLimiterForTests();
  blockLiveFetch();
});

function memoryCache(): FeedCache {
  const store = new Map<string, string>();
  return {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v) => void store.set(k, v),
    delete: async (k) => void store.delete(k),
  };
}

describe("service cache (30-day TTL)", () => {
  it("serves repeat requests from cache, keeping the original pulled_at", async () => {
    const c = clock();
    const f = fakeGoogle([() => ({ json: IDEAS_PAGE_2 })]);
    const deps: KeywordPlannerServiceDeps = {
      readEnv: reader(ENV_FULL),
      fetchImpl: f.fetchImpl,
      now: c.now,
      sleep: c.sleep,
      cache: memoryCache(),
    };
    const first = await getKeywordIdeas({ seed: { keywords: ["tee"] } }, deps);
    c.advance(24 * 60 * 60 * 1000);
    const second = await getKeywordIdeas({ seed: { keywords: ["Tee"] } }, deps);
    expect(f.ads()).toHaveLength(1);
    expect(first.connected && first.cached).toBe(false);
    expect(second.connected && second.cached).toBe(true);
    expect(second.pulled_at).toBe(first.pulled_at);
    expect(second.rows[0].pulled_at).toBe("2026-12-04T22:00:00.000Z");
  });

  it("refetches after 30 days", async () => {
    const c = clock();
    const f = fakeGoogle([
      () => ({
        json: {
          results: [
            { text: "tee", keywordMetrics: { avgMonthlySearches: "10" } },
          ],
        },
      }),
    ]);
    const deps: KeywordPlannerServiceDeps = {
      readEnv: reader(ENV_FULL),
      fetchImpl: f.fetchImpl,
      now: c.now,
      sleep: c.sleep,
      cache: memoryCache(),
    };
    await getKeywordMetrics({ keywords: ["tee"] }, deps);
    c.advance(KEYWORD_PLANNER_CACHE_TTL_MS - 1000);
    await getKeywordMetrics({ keywords: ["tee"] }, deps);
    expect(f.ads()).toHaveLength(1);
    c.advance(2000);
    await getKeywordMetrics({ keywords: ["tee"] }, deps);
    expect(f.ads()).toHaveLength(2);
  });

  it("rejects an empty seed without calling Google", async () => {
    const f = fakeGoogle([() => ({ json: {} })]);
    await expect(
      getKeywordIdeas(
        { seed: { keywords: ["  "] } },
        { readEnv: reader(ENV_FULL), fetchImpl: f.fetchImpl, sleep: noSleep },
      ),
    ).rejects.toMatchObject({ code: "invalid_request" });
    expect(f.calls).toHaveLength(0);
  });

  it("calls nothing but the two planning methods", async () => {
    const f = fakeGoogle([() => ({ json: { results: [] } })]);
    const deps = {
      readEnv: reader(ENV_FULL),
      fetchImpl: f.fetchImpl,
      sleep: noSleep,
    };
    await getKeywordIdeas({ seed: { keywords: ["a"] } }, deps);
    await getKeywordMetrics({ keywords: ["a"] }, deps);
    const methods = new Set(f.ads().map((c) => c.url.split(":").pop()));
    expect(methods).toEqual(
      new Set(["generateKeywordIdeas", "generateKeywordHistoricalMetrics"]),
    );
  });
});
