import { describe, expect, it, vi } from "vitest";
import {
  MOZ_ENDPOINT,
  MOZ_METHOD_BRAND_AUTHORITY,
  MOZ_METHOD_KEYWORD_METRICS,
  MOZ_METHOD_SITE_METRICS,
  MOZ_MONTHLY_ROW_CAP_DEFAULT,
  MOZ_NOT_CONNECTED_FLAG_OFF,
  MOZ_ROW_COST,
  MOZ_MIN_INTERVAL_MS_DEFAULT,
  getMozConnectionStatus,
  memoryMozStore,
  mozCacheKey,
  mozJsonRpc,
  parseMinIntervalMs,
  parseMonthlyRowCap,
  parseSiteMetrics,
} from "./moz";

const now = () => new Date("2026-12-04T22:40:00.000Z");
const month = "2026-12";
const siteKey = mozCacheKey("site", "https://thankfulvibe.com/", month);

function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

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

  it("defaults the monthly cap to 45 and falls back on a bad value", () => {
    expect(parseMonthlyRowCap(undefined)).toBe(MOZ_MONTHLY_ROW_CAP_DEFAULT);
    expect(parseMonthlyRowCap("")).toBe(45);
    expect(parseMonthlyRowCap("45")).toBe(45);
    expect(parseMonthlyRowCap("nope")).toBe(45);
    expect(parseMonthlyRowCap("-1")).toBe(45);
  });

  it("defaults the min interval to 10000 ms and falls back on a bad value", () => {
    expect(parseMinIntervalMs(undefined)).toBe(MOZ_MIN_INTERVAL_MS_DEFAULT);
    expect(parseMinIntervalMs("")).toBe(10_000);
    expect(parseMinIntervalMs("10000")).toBe(10_000);
    expect(parseMinIntervalMs("nope")).toBe(10_000);
    expect(parseMinIntervalMs("-5")).toBe(10_000);
  });
});

describe("mozJsonRpc cache, cap and throttle", () => {
  it("does not re-pull the same URL within the month", async () => {
    const store = memoryMozStore();
    let calledUrl: string | undefined;
    let calledInit: RequestInit | undefined;
    const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
      calledUrl = input;
      calledInit = init;
      return jsonOk({
        result: { site_metrics: { domain_authority: 12 } },
      });
    });
    const deps = {
      fetch: fetchFn,
      store,
      throttle: { lastRequestAtMs: null },
      now,
      sleep: vi.fn(async () => undefined),
      cap: 45,
    };
    const request = {
      token: "token",
      method: MOZ_METHOD_SITE_METRICS,
      params: {
        data: {
          site_query: { query: "https://thankfulvibe.com/", scope: "domain" },
        },
      },
      rowsCharged: MOZ_ROW_COST.siteMetrics,
      cacheKey: siteKey,
    };
    const first = await mozJsonRpc(request, deps);
    const second = await mozJsonRpc(request, deps);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(calledUrl).toBe(MOZ_ENDPOINT);
    const headers = calledInit?.headers;
    if (!headers || typeof headers !== "object" || Array.isArray(headers)) {
      throw new Error("expected header object");
    }
    expect(headers).toMatchObject({ "x-moz-token": "token" });
    const rawBody = calledInit?.body;
    if (typeof rawBody !== "string") {
      throw new Error("expected string body");
    }
    const body: unknown = JSON.parse(rawBody);
    if (typeof body !== "object" || body === null || !("method" in body)) {
      throw new Error("expected JSON-RPC body");
    }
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
    const fetchFn = vi.fn(async () => jsonOk({}));
    await expect(
      mozJsonRpc(
        {
          token: "token",
          method: MOZ_METHOD_BRAND_AUTHORITY,
          params: {},
          rowsCharged: MOZ_ROW_COST.brandAuthority,
          cacheKey: mozCacheKey("brand", "https://thankfulvibe.com/", month),
        },
        {
          fetch: fetchFn,
          store,
          throttle: { lastRequestAtMs: null },
          now,
          cap: 45,
        },
      ),
    ).rejects.toThrow(/cap reached/);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("waits 10 seconds between live requests", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () => jsonOk({ result: {} }));
    const sleep = vi.fn(async () => undefined);
    const deps = {
      fetch: fetchFn,
      store,
      throttle: { lastRequestAtMs: now().getTime() - 2000 },
      now,
      sleep,
      cap: 45,
    };
    await mozJsonRpc(
      {
        token: "token",
        method: MOZ_METHOD_KEYWORD_METRICS,
        params: {
          data: {
            serp_query: { keyword: "thankful vibe", locale: "en-US" },
            options: { include_intent: false },
          },
        },
        rowsCharged: MOZ_ROW_COST.keywordMetrics,
        cacheKey: mozCacheKey("keyword", "thankful vibe", month),
      },
      deps,
    );
    expect(sleep).toHaveBeenCalledWith(MOZ_MIN_INTERVAL_MS_DEFAULT - 2000);
  });
});
