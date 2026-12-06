import { describe, expect, it, vi } from "vitest";
import {
  MOZ_JSONRPC_ID_PATTERN,
  MOZ_LIST_LIMIT,
  MOZ_LOCALE,
  MOZ_METHOD_ASYNC_LOOKUP,
  MOZ_METHOD_KEYWORD_METRICS,
  MOZ_METHOD_KEYWORD_SUGGEST,
  memoryMozStore,
  mozCacheKey,
} from "./moz";
import {
  MOZ_KEYWORD_DEVICE,
  MOZ_KEYWORD_ENGINE,
  mozKeywordSerpQuery,
  mozKeywordTarget,
} from "./moz-keyword-query";
import {
  fetchMozKeywordMetrics,
  fetchMozKeywordSerp,
  peekMozKeywordSection,
} from "./moz-keyword-fetch";
import { fetchMozKeywordSuggestions } from "./moz-keyword-suggestions";

const month = "2026-12";
const keyword = "thankful vibe";
const target = mozKeywordTarget(keyword);

function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

function clock(start = new Date("2026-12-05T21:20:00.000Z")) {
  let time = start.getTime();
  return {
    now: () => new Date(time),
    sleep: async (ms: number) => {
      time += ms;
    },
  };
}

function deps(
  store: ReturnType<typeof memoryMozStore>,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
  time = clock(),
) {
  return {
    fetch: fetchFn,
    store,
    throttle: { lastRequestAtMs: null as number | null },
    now: time.now,
    sleep: time.sleep,
    cap: 2500,
    minIntervalMs: 0,
  };
}

function readRpc(init?: RequestInit): {
  id: string;
  method: string;
  params: unknown;
} {
  const rawBody = init?.body;
  if (typeof rawBody !== "string") throw new Error("expected string body");
  const parsed: unknown = JSON.parse(rawBody);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("expected object");
  }
  if (!("id" in parsed) || typeof parsed.id !== "string") {
    throw new Error("expected id");
  }
  if (!("method" in parsed) || typeof parsed.method !== "string") {
    throw new Error("expected method");
  }
  return {
    id: parsed.id,
    method: parsed.method,
    params: "params" in parsed ? parsed.params : null,
  };
}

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

describe("keyword research pull cache and failed-call accounting", () => {
  it("charges 0 on a metrics cache hit and peeks without fetching", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const rpc = readRpc(init);
      expect(MOZ_JSONRPC_ID_PATTERN.test(rpc.id)).toBe(true);
      expect(rpc.method).toBe(MOZ_METHOD_KEYWORD_METRICS);
      expect(rpc.params).toEqual({
        data: {
          serp_query: mozKeywordSerpQuery(keyword),
          options: { include_intent: true },
        },
      });
      return jsonOk(metricsPayload);
    });
    const first = await fetchMozKeywordMetrics(
      keyword,
      "token",
      deps(store, fetchFn),
    );
    const second = await fetchMozKeywordMetrics(
      keyword,
      "token",
      deps(store, fetchFn),
    );
    expect(first.rowsCharged).toBe(5);
    expect(first.metrics.volume).toBe(90);
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(store.monthRowsUsed(month)).toBe(5);
    const peeked = await peekMozKeywordSection(
      store,
      "kw_metrics",
      keyword,
      new Date("2026-12-05T21:20:00.000Z"),
    );
    expect(peeked?.pulledAt).toBe(first.pulledAt);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("does not cache or count a failed metrics call", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({ jsonrpc: "2.0", error: { code: -32000, message: "nope" } }),
    );
    await expect(
      fetchMozKeywordMetrics(keyword, "token", deps(store, fetchFn)),
    ).rejects.toThrow(/JSON-RPC error/);
    expect(
      await store.get(mozCacheKey("kw_metrics", target, month)),
    ).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
  });

  it("does not increment or cache on HTTP failure for stored SERP", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () => new Response("fail", { status: 500 }));
    await expect(
      fetchMozKeywordSerp(keyword, "token", deps(store, fetchFn)),
    ).rejects.toThrow(/HTTP 500/);
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });

  it("polls suggestions, charges one row per result, and cache-hits at 0", async () => {
    const store = memoryMozStore();
    const methods: string[] = [];
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const rpc = readRpc(init);
      methods.push(rpc.method);
      expect(MOZ_JSONRPC_ID_PATTERN.test(rpc.id)).toBe(true);
      if (rpc.method === MOZ_METHOD_KEYWORD_SUGGEST) {
        expect(rpc.params).toEqual({
          data: {
            serp_query: {
              keyword,
              locale: MOZ_LOCALE,
              device: MOZ_KEYWORD_DEVICE,
              engine: MOZ_KEYWORD_ENGINE,
              vicinity: "",
            },
            options: { strategy: "default" },
            page: { n: 0, limit: MOZ_LIST_LIMIT },
          },
        });
        return jsonOk({
          result: { async_call: { id: "job-1", status: "pending" } },
        });
      }
      if (rpc.method === MOZ_METHOD_ASYNC_LOOKUP) {
        return jsonOk({
          result: {
            async_call: {
              id: "job-1",
              status: "complete",
              result: {
                suggestions: [
                  { keyword: "thankful vibe shirts", relevance: 0.9 },
                ],
              },
              error: null,
            },
          },
        });
      }
      throw new Error(`unexpected ${rpc.method}`);
    });
    const first = await fetchMozKeywordSuggestions(
      keyword,
      "token",
      deps(store, fetchFn),
    );
    expect(first.rowsCharged).toBe(1);
    expect(first.suggestions.rows).toEqual([
      { keyword: "thankful vibe shirts", relevance: 0.9 },
    ]);
    const second = await fetchMozKeywordSuggestions(
      keyword,
      "token",
      deps(store, fetchFn),
    );
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(store.monthRowsUsed(month)).toBe(1);
    expect(methods).toEqual([
      MOZ_METHOD_KEYWORD_SUGGEST,
      MOZ_METHOD_ASYNC_LOOKUP,
    ]);
  });

  it("caches a completed NotFound suggestion job at 0 rows", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const rpc = readRpc(init);
      if (rpc.method === MOZ_METHOD_KEYWORD_SUGGEST) {
        return jsonOk({
          result: {
            async_call: {
              id: "job-empty",
              status: "complete",
              error: { code: "NotFoundError", message: "no suggestions" },
            },
          },
        });
      }
      throw new Error(`unexpected ${rpc.method}`);
    });
    const result = await fetchMozKeywordSuggestions(
      keyword,
      "token",
      deps(store, fetchFn),
    );
    expect(result.rowsCharged).toBe(0);
    expect(result.suggestions.rows).toEqual([]);
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(
      await store.get(mozCacheKey("kw_suggest", target, month)),
    ).not.toBeNull();
  });

  it("does not cache or count a failed suggestion job", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const rpc = readRpc(init);
      if (rpc.method === MOZ_METHOD_KEYWORD_SUGGEST) {
        return jsonOk({
          result: {
            async_call: {
              id: "job-bad",
              status: "complete",
              error: { code: -32653, message: "job failed" },
            },
          },
        });
      }
      throw new Error(`unexpected ${rpc.method}`);
    });
    await expect(
      fetchMozKeywordSuggestions(keyword, "token", deps(store, fetchFn)),
    ).rejects.toThrow(/job failed/);
    expect(
      await store.get(mozCacheKey("kw_suggest", target, month)),
    ).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
  });
});
