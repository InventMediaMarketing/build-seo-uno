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
  normalizeMozSiteQuery,
  parseMinIntervalMs,
  parseMonthlyRowCap,
  MOZ_JSONRPC_ID_PATTERN,
  createMozJsonRpcId,
} from "./moz";
import { createKvMozStore, mozUsageKey } from "./moz-kv";
import { fetchMozSiteMetrics } from "./moz-fetch";
import { parseSiteMetrics } from "./moz-parse";

const now = () => new Date("2026-12-04T22:40:00.000Z");
const month = "2026-12";
const siteKey = mozCacheKey("site", "https://thankfulvibe.com/", month);

function readRpcId(body: unknown): string {
  if (typeof body !== "object" || body === null || !("id" in body)) {
    throw new Error("expected JSON-RPC id");
  }
  const id = body.id;
  if (typeof id !== "string") {
    throw new Error("expected string JSON-RPC id");
  }
  return id;
}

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
    expect(body).toHaveProperty("id");
    const rpcId = readRpcId(body);
    expect(typeof rpcId).toBe("string");
    expect(rpcId).toMatch(MOZ_JSONRPC_ID_PATTERN);
    expect(rpcId).not.toBe(siteKey);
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

describe("normalizeMozSiteQuery and KV store", () => {
  it("canonicalizes a bare domain to https://host/", async () => {
    expect(normalizeMozSiteQuery("thankfulvibe.com")).toBe(
      "https://thankfulvibe.com/",
    );
    expect(normalizeMozSiteQuery("https://ThankfulVibe.com/about")).toBe(
      "https://thankfulvibe.com/",
    );
    expect(mozUsageKey("2026-12")).toBe("moz:usage:2026-12");

    const map = new Map<string, string>();
    const store = createKvMozStore({
      get: (key) => map.get(key) ?? null,
      put: (key, value) => {
        map.set(key, value);
      },
    });
    await store.set({
      key: "moz:2026-12:site:https://thankfulvibe.com/",
      month: "2026-12",
      pulledAt: "2026-12-05T17:00:00.000Z",
      rowsCharged: 1,
      payload: { result: { site_metrics: { domain_authority: 20 } } },
    });
    expect(await store.monthRowsUsed("2026-12")).toBe(1);
    const cached = await store.get(
      "moz:2026-12:site:https://thankfulvibe.com/",
    );
    expect(cached?.rowsCharged).toBe(1);
  });
});

describe("fetchMozSiteMetrics", () => {
  it("charges 1 row on a live site-metrics call and 0 on a cache hit", async () => {
    const store = memoryMozStore();
    let calledUrl: string | undefined;
    let calledInit: RequestInit | undefined;
    const fetchFn = vi.fn(async (input: string, init?: RequestInit) => {
      calledUrl = input;
      calledInit = init;
      return jsonOk({
        result: {
          site_metrics: {
            domain_authority: 34,
            page_authority: 28,
            spam_score: 3,
          },
        },
      });
    });
    const deps = {
      fetch: fetchFn,
      store,
      throttle: { lastRequestAtMs: null },
      now,
      cap: 2500,
    };
    const first = await fetchMozSiteMetrics("thankfulvibe.com", "token", deps);
    const second = await fetchMozSiteMetrics("thankfulvibe.com", "token", deps);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(first.query).toBe("https://thankfulvibe.com/");
    expect(first.fromCache).toBe(false);
    expect(first.rowsCharged).toBe(1);
    expect(first.metrics).toMatchObject({
      domainAuthority: 34,
      pageAuthority: 28,
      spamScore: 3,
    });
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(store.monthRowsUsed(month)).toBe(1);
    expect(calledUrl).toBe(MOZ_ENDPOINT);
    const rawBody = calledInit?.body;
    if (typeof rawBody !== "string") {
      throw new Error("expected string body");
    }
    const body: unknown = JSON.parse(rawBody);
    if (typeof body !== "object" || body === null || !("method" in body)) {
      throw new Error("expected JSON-RPC body");
    }
    expect(body.method).toBe(MOZ_METHOD_SITE_METRICS);
    const rpcId = readRpcId(body);
    expect(typeof rpcId).toBe("string");
    expect(rpcId).toMatch(MOZ_JSONRPC_ID_PATTERN);
    expect(rpcId).not.toBe(
      mozCacheKey("site", "https://thankfulvibe.com/", month),
    );
  });
});

describe("Moz JSON-RPC request id and failed-call accounting", () => {
  function siteRequest() {
    return {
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
  }

  it("creates request ids that match Moz's required pattern and are not cache keys", () => {
    const id = createMozJsonRpcId();
    expect(id).toMatch(MOZ_JSONRPC_ID_PATTERN);
    expect(id).not.toBe(siteKey);
    expect(siteKey).not.toMatch(MOZ_JSONRPC_ID_PATTERN);
  });

  it("does not write the cache or increment the counter on HTTP 400", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          code: -32654,
          message: "Request ID must be [A-Za-z0-9-].",
        }),
        { status: 400 },
      );
    });
    await expect(
      mozJsonRpc(siteRequest(), {
        fetch: fetchFn,
        store,
        throttle: { lastRequestAtMs: null },
        now,
        cap: 2500,
      }),
    ).rejects.toThrow(/Moz HTTP 400/);
    expect(await store.get(siteKey)).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });

  it("does not write the cache or increment the counter on a JSON-RPC error body", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({
        jsonrpc: "2.0",
        id: "00000000-0000-0000-0000-000000000000",
        error: { code: -32654, message: "Request ID must be [A-Za-z0-9-]." },
      }),
    );
    await expect(
      mozJsonRpc(siteRequest(), {
        fetch: fetchFn,
        store,
        throttle: { lastRequestAtMs: null },
        now,
        cap: 2500,
      }),
    ).rejects.toThrow(/Moz JSON-RPC error -32654/);
    expect(await store.get(siteKey)).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });
});
