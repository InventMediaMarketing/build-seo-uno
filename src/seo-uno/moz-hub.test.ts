import { describe, expect, it, vi } from "vitest";
import {
  MOZ_METHOD_BRAND_AUTHORITY,
  MOZ_METHOD_DISTRIBUTIONS,
  MOZ_METHOD_INDEX,
  MOZ_METHOD_QUOTA,
  MOZ_QUOTA_PATH_DATA,
  MOZ_ROW_COST,
  memoryMozStore,
  mozCacheKey,
} from "./moz";
import {
  fetchMozBrandAuthority,
  fetchMozDistributions,
  fetchMozHistories,
  fetchMozIndex,
  fetchMozQuota,
  fetchMozSiteMetrics,
  peekMozSection,
} from "./moz-fetch";
import {
  historyRowsCharged,
  parseBrandAuthority,
  parseDistributions,
  parseHistories,
  parseIndexFreshness,
  parseQuota,
  parseSiteMetrics,
} from "./moz-parse";

const now = () => new Date("2026-12-05T20:00:00.000Z");
const month = "2026-12";

function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

function deps(
  store: ReturnType<typeof memoryMozStore>,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
) {
  return {
    fetch: fetchFn,
    store,
    throttle: { lastRequestAtMs: null as number | null },
    now,
    cap: 2500,
    minIntervalMs: 0,
  };
}

describe("per-method field mapping", () => {
  it("maps site metrics fields Moz returns and drops page-scoped counts", () => {
    const metrics = parseSiteMetrics({
      result: {
        site_query: {
          query: "https://thankfulvibe.com/",
          scope: "domain",
          site_query_suggestion: null,
        },
        site_metrics: {
          root_domain: "thankfulvibe.com",
          title: "Thankful Vibe",
          last_crawled: "2026-11-02",
          http_code: 200,
          domain_authority: 4,
          page_authority: 40,
          spam_score: -1,
          link_propensity: 0.2,
          root_domains_to_root_domain: 10,
          indirect_root_domains_to_root_domain: 2,
          nofollow_root_domains_to_root_domain: 1,
          deleted_root_domains_to_root_domain: 0,
          pages_to_root_domain: 20,
          external_pages_to_root_domain: 18,
          external_nofollow_pages_to_root_domain: 3,
          external_redirect_pages_to_root_domain: 1,
          deleted_pages_to_root_domain: 0,
          external_indirect_pages_to_root_domain: 4,
          root_domains_from_root_domain: 7,
          nofollow_root_domains_from_root_domain: 1,
          pages_from_root_domain: 12,
          nofollow_pages_from_root_domain: 2,
          pages_crawled_from_root_domain: 30,
          pages_to_page: 999,
          root_domains_to_page: 888,
        },
      },
    });
    expect(metrics.domainAuthority).toBe(4);
    expect(metrics.pageAuthority).toBe(40);
    expect(metrics.spamScore).toBe(-1);
    expect(metrics.linkPropensity).toBe(0.2);
    expect(metrics.rootDomain).toBe("thankfulvibe.com");
    expect(metrics.title).toBe("Thankful Vibe");
    expect(metrics.lastCrawled).toBe("2026-11-02");
    expect(metrics.httpCode).toBe(200);
    expect(metrics.linkingDomains).toBe(10);
    expect(metrics.externalLinkingPages).toBe(18);
    expect(metrics.outboundDomains).toBe(7);
    expect(metrics.pagesCrawledOnThisDomain).toBe(30);
    expect(metrics).not.toHaveProperty("pagesToPage");
    expect(JSON.stringify(metrics)).not.toContain("999");
  });

  it("maps only domain-scope distribution series and keeps official bucket order", () => {
    const parsed = parseDistributions({
      result: {
        site_metrics_distributions: {
          root_domains_to_root_domain_by_domain_authority: [1, 2, 3],
          root_domains_to_root_domain_by_spam_score: [4, 5],
          root_domains_to_root_domain_by_root_domains: [6],
          nofollow_root_domains_to_root_domain_by_domain_authority: [9],
          root_domains_to_page_by_domain_authority: [100],
          root_domains_to_subdomain_by_spam_score: [200],
        },
      },
    });
    expect(parsed.series.map((s) => s.field)).toEqual([
      "root_domains_to_root_domain_by_domain_authority",
      "root_domains_to_root_domain_by_spam_score",
      "root_domains_to_root_domain_by_root_domains",
    ]);
    expect(parsed.series[0]?.values).toEqual([1, 2, 3]);
    expect(parsed.nofollowSeries).toHaveLength(1);
    expect(JSON.stringify(parsed)).not.toContain("100");
  });

  it("maps monthly history values for the four requested series only", () => {
    const parsed = parseHistories({
      result: {
        site_metrics_histories: {
          monthly_history_values: [
            {
              metric_name: "domain_authority",
              metric_values: [
                { date: "2026-10", value: 3 },
                { date: "2026-11", value: 4 },
              ],
            },
            {
              metric_name: "pages_to_page",
              metric_values: [{ date: "2026-11", value: 9 }],
            },
          ],
        },
      },
    });
    expect(parsed.series.map((s) => s.metricName)).toEqual([
      "domain_authority",
      "page_authority",
      "root_domains_to_root_domain",
      "external_pages_to_root_domain",
    ]);
    expect(parsed.series[0]?.points).toEqual([
      { date: "2026-10", value: 3 },
      { date: "2026-11", value: 4 },
    ]);
    expect(parsed.series[1]?.points).toEqual([]);
    expect(
      historyRowsCharged({
        result: {
          site_metrics_histories: { monthly_history_values: [{}, {}] },
        },
      }),
    ).toBe(2);
  });

  it("maps brand authority, quota, and index id without inventing a last-updated date", () => {
    expect(
      parseBrandAuthority({
        result: { site_metrics: { brand_authority_score: 12 } },
      }).brandAuthorityScore,
    ).toBe(12);
    expect(
      parseBrandAuthority({ result: { site_metrics: {} } }).brandAuthorityScore,
    ).toBeNull();
    const quota = parseQuota(
      {
        result: {
          quota: {
            path: "api.limits.data.rows",
            account_id: 123456,
            allotted: 3000,
            used: 1,
            reset: "month",
            overage: false,
            period_start: 1796112000,
            period_reset: 1798790400,
          },
        },
      },
      MOZ_QUOTA_PATH_DATA,
    );
    expect(quota.remaining).toBe(2999);
    expect(quota).not.toHaveProperty("account_id");
    expect(JSON.stringify(quota)).not.toContain("123456");
    expect(parseIndexFreshness({ result: { index_id: "abc==" } })).toEqual({
      indexId: "abc==",
    });
    expect(parseIndexFreshness({ result: {} }).indexId).toBeNull();
  });
});

describe("hub pull cache and failed-call accounting", () => {
  it("charges 0 on a cache hit and peeks without fetching", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({
        result: { site_metrics: { domain_authority: 4, spam_score: -1 } },
      }),
    );
    const first = await fetchMozSiteMetrics(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    const second = await fetchMozSiteMetrics(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    expect(first.rowsCharged).toBe(1);
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(store.monthRowsUsed(month)).toBe(1);
    const peeked = await peekMozSection(
      store,
      "site",
      "thankfulvibe.com",
      now(),
    );
    expect(peeked?.pulledAt).toBe(first.pulledAt);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("records the actual history series count and does not count a failed brand call", async () => {
    const store = memoryMozStore();
    const historyFn = vi.fn(async () =>
      jsonOk({
        result: {
          site_metrics_histories: {
            monthly_history_values: [
              {
                metric_name: "domain_authority",
                metric_values: [{ date: "2026-11", value: 4 }],
              },
              {
                metric_name: "page_authority",
                metric_values: [{ date: "2026-11", value: 40 }],
              },
            ],
          },
        },
      }),
    );
    const history = await fetchMozHistories(
      "thankfulvibe.com",
      "token",
      deps(store, historyFn),
    );
    expect(history.rowsCharged).toBe(2);
    expect(history.histories.series[0]?.points[0]?.value).toBe(4);
    expect(historyFn).toHaveBeenCalled();

    const failFn = vi.fn(async () =>
      jsonOk({
        jsonrpc: "2.0",
        error: { code: -32000, message: "nope" },
      }),
    );
    await expect(
      fetchMozBrandAuthority("thankfulvibe.com", "token", deps(store, failFn)),
    ).rejects.toThrow(/JSON-RPC error/);
    expect(
      await store.get(mozCacheKey("brand", "https://thankfulvibe.com/", month)),
    ).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(2);
  });

  it("does not increment or cache on HTTP failure for distributions", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () => {
      return new Response("fail", { status: 500 });
    });
    await expect(
      fetchMozDistributions("thankfulvibe.com", "token", deps(store, fetchFn)),
    ).rejects.toThrow(/HTTP 500/);
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });

  it("runs free quota and index lookups at 0 rows", async () => {
    const store = memoryMozStore();
    const quota = await fetchMozQuota(
      MOZ_QUOTA_PATH_DATA,
      "token",
      deps(store, async () =>
        jsonOk({
          result: {
            quota: {
              path: MOZ_QUOTA_PATH_DATA,
              allotted: 3000,
              used: 1,
              overage: false,
              reset: "month",
              period_start: 1796112000,
              period_reset: 1798790400,
            },
          },
        }),
      ),
    );
    const index = await fetchMozIndex(
      "token",
      deps(store, async () => jsonOk({ result: { index_id: "idx" } })),
    );
    expect(quota.rowsCharged).toBe(0);
    expect(quota.quota.remaining).toBe(2999);
    expect(index.rowsCharged).toBe(0);
    expect(index.index.indexId).toBe("idx");
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });

  it("sends the documented methods for distributions and brand", async () => {
    const store = memoryMozStore();
    let distMethod: unknown;
    await fetchMozDistributions(
      "thankfulvibe.com",
      "token",
      deps(store, async (_url, init) => {
        const rawBody = init?.body;
        if (typeof rawBody !== "string")
          throw new Error("expected string body");
        const parsed: unknown = JSON.parse(rawBody);
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          !("method" in parsed) ||
          typeof parsed.method !== "string"
        ) {
          throw new Error("expected method");
        }
        distMethod = parsed.method;
        return jsonOk({
          result: { site_metrics_distributions: {} },
        });
      }),
    );
    let brandMethod: unknown;
    await fetchMozBrandAuthority(
      "thankfulvibe.com",
      "token",
      deps(store, async (_url, init) => {
        const rawBody = init?.body;
        if (typeof rawBody !== "string")
          throw new Error("expected string body");
        const parsed: unknown = JSON.parse(rawBody);
        if (
          typeof parsed !== "object" ||
          parsed === null ||
          !("method" in parsed) ||
          typeof parsed.method !== "string"
        ) {
          throw new Error("expected method");
        }
        brandMethod = parsed.method;
        return jsonOk({
          result: { site_metrics: { brand_authority_score: null } },
        });
      }),
    );
    expect(distMethod).toBe(MOZ_METHOD_DISTRIBUTIONS);
    expect(brandMethod).toBe(MOZ_METHOD_BRAND_AUTHORITY);
    expect(MOZ_METHOD_QUOTA).toBe("quota.lookup");
    expect(MOZ_METHOD_INDEX).toBe("metadata.index.fetch");
    expect(MOZ_ROW_COST.history).toBe(4);
  });
});
