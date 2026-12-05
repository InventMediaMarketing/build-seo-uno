import { describe, expect, it, vi } from "vitest";
import {
  MOZ_ENDPOINT,
  MOZ_METHOD_BRAND_AUTHORITY,
  MOZ_METHOD_KEYWORD_METRICS,
  MOZ_METHOD_SITE_METRICS,
  MOZ_MONTHLY_ROW_CAP_DEFAULT,
  MOZ_NOT_CONNECTED_FLAG_OFF,
  MOZ_ROW_COST,
  MOZ_THROTTLE_MS,
  getMozConnectionStatus,
  memoryMozStore,
  mozCacheKey,
  mozJsonRpc,
  parseMonthlyRowCap,
  parseSiteMetrics,
} from "./moz";

describe("Moz connection and cap", () => {
  it("stays flagged off without a token and does not invent data", () => {
    expect(getMozConnectionStatus({})).toMatchObject({
      connected: false,
      flaggedOn: false,
      hasToken: false,
      pulledAt: null,
      reason: MOZ_NOT_CONNECTED_FLAG_OFF,
    });
  });

  it("defaults the monthly cap to 45", () => {
    expect(parseMonthlyRowCap(undefined)).toBe(MOZ_MONTHLY_ROW_CAP_DEFAULT);
    expect(parseMonthlyRowCap("45")).toBe(45);
    expect(parseMonthlyRowCap("nope")).toBe(45);
  });
});

describe("mozJsonRpc cache, cap and throttle", () => {
  const now = () => new Date("2026-12-04T22:40:00.000Z");
  const month = "2026-12";
  const key = mozCacheKey("site", "https://thankfulvibe.com/", month);

  it("does not re-pull the same URL within the month", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            result: { site_metrics: { domain_authority: 12 } },
          }),
          {
            status: 200,
          },
        ),
    );
    const deps = {
      fetch: fetchFn as unknown as typeof fetch,
      store,
      throttle: { lastRequestAtMs: null },
      now,
      sleep: vi.fn(async () => undefined),
      cap: 45,
    };
    const first = await mozJsonRpc(
      "token",
      MOZ_METHOD_SITE_METRICS,
      {
        data: {
          site_query: { query: "https://thankfulvibe.com/", scope: "domain" },
        },
      },
      deps,
      MOZ_ROW_COST.siteMetrics,
      key,
    );
    const second = await mozJsonRpc(
      "token",
      MOZ_METHOD_SITE_METRICS,
      {
        data: {
          site_query: { query: "https://thankfulvibe.com/", scope: "domain" },
        },
      },
      deps,
      MOZ_ROW_COST.siteMetrics,
      key,
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(fetchFn.mock.calls[0][0]).toBe(MOZ_ENDPOINT);
    expect((fetchFn.mock.calls[0][1] as RequestInit).headers).toMatchObject({
      "x-moz-token": "token",
    });
    const body = JSON.parse(
      String((fetchFn.mock.calls[0][1] as RequestInit).body),
    );
    expect(body.method).toBe(MOZ_METHOD_SITE_METRICS);
    expect(first.fromCache).toBe(false);
    expect(first.rowsCharged).toBe(1);
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(parseSiteMetrics(first.payload).domainAuthority).toBe(12);
  });

  it("refuses a call that would exceed the monthly cap", async () => {
    const store = memoryMozStore();
    await store.set({
      key: "moz:2026-12:other:x",
      month,
      pulledAt: now().toISOString(),
      rowsCharged: 45,
      payload: {},
    });
    const fetchFn = vi.fn();
    await expect(
      mozJsonRpc(
        "token",
        MOZ_METHOD_BRAND_AUTHORITY,
        {},
        {
          fetch: fetchFn as unknown as typeof fetch,
          store,
          throttle: { lastRequestAtMs: null },
          now,
          cap: 45,
        },
        MOZ_ROW_COST.brandAuthority,
        mozCacheKey("brand", "https://thankfulvibe.com/", month),
      ),
    ).rejects.toThrow(/cap reached/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("waits 10 seconds between live requests", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(
      async () => new Response(JSON.stringify({ result: {} }), { status: 200 }),
    );
    const sleep = vi.fn(async () => undefined);
    const deps = {
      fetch: fetchFn as unknown as typeof fetch,
      store,
      throttle: { lastRequestAtMs: now().getTime() - 2000 },
      now,
      sleep,
      cap: 45,
    };
    await mozJsonRpc(
      "token",
      MOZ_METHOD_KEYWORD_METRICS,
      {
        data: {
          serp_query: { keyword: "thankful vibe", locale: "en-US" },
          options: { include_intent: false },
        },
      },
      deps,
      MOZ_ROW_COST.keywordMetrics,
      mozCacheKey("keyword", "thankful vibe", month),
    );
    expect(sleep).toHaveBeenCalledWith(MOZ_THROTTLE_MS - 2000);
  });
});
