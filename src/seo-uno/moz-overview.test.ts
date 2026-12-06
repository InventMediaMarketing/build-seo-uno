import { describe, expect, it, vi } from "vitest";
import {
  MOZ_COMPETITOR_RESERVE,
  MOZ_JSONRPC_ID_PATTERN,
  MOZ_LIST_LIMIT,
  MOZ_LOCALE,
  MOZ_METHOD_ASYNC_LOOKUP,
  MOZ_METHOD_COMPETITORS,
  MOZ_METHOD_INTERSECT,
  MOZ_METHOD_RANKING_COUNT,
  MOZ_METHOD_RANKING_LIST,
  MOZ_METHOD_TOP_PAGES,
  MOZ_ROW_COST,
  memoryMozStore,
  mozCacheKey,
} from "./moz";
import { peekMozSection } from "./moz-fetch";
import {
  fetchMozIntersect,
  fetchMozRankingCount,
  fetchMozRankingList,
  fetchMozTopPages,
} from "./moz-overview-fetch";
import { fetchMozCompetitors } from "./moz-overview-competitors";

const month = "2026-12";
const query = "https://thankfulvibe.com/";

function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

function clock(start = new Date("2026-12-05T20:00:00.000Z")) {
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
  if (typeof parsed !== "object" || parsed === null)
    throw new Error("expected object");
  if (!("id" in parsed) || typeof parsed.id !== "string")
    throw new Error("expected id");
  if (!("method" in parsed) || typeof parsed.method !== "string") {
    throw new Error("expected method");
  }
  return {
    id: parsed.id,
    method: parsed.method,
    params: "params" in parsed ? parsed.params : null,
  };
}

describe("domain overview pull cache and failed-call accounting", () => {
  it("charges 0 on a top-pages cache hit and peeks without fetching", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({
        result: {
          top_pages: [
            {
              page: "thankfulvibe.com/",
              page_authority: 40,
              pages_to_root_domain: 9,
            },
          ],
        },
      }),
    );
    const first = await fetchMozTopPages(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    const second = await fetchMozTopPages(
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
      "top_pages",
      "thankfulvibe.com",
      new Date("2026-12-05T20:00:00.000Z"),
    );
    expect(peeked?.pulledAt).toBe(first.pulledAt);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(first.topPages.rows[0]).not.toHaveProperty("pagesToRootDomain");
  });

  it("does not cache or count a failed ranking-count call", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({ jsonrpc: "2.0", error: { code: -32000, message: "nope" } }),
    );
    await expect(
      fetchMozRankingCount("thankfulvibe.com", "token", deps(store, fetchFn)),
    ).rejects.toThrow(/JSON-RPC error/);
    expect(
      await store.get(mozCacheKey("ranking_count", query, month)),
    ).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
  });

  it("does not increment or cache on HTTP failure for ranking list", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () => new Response("fail", { status: 500 }));
    await expect(
      fetchMozRankingList("thankfulvibe.com", "token", deps(store, fetchFn)),
    ).rejects.toThrow(/HTTP 500/);
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });

  it("polls competitors, charges twice the returned count, and cache-hits at 0", async () => {
    const store = memoryMozStore();
    const methods: string[] = [];
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const rpc = readRpc(init);
      methods.push(rpc.method);
      if (rpc.method === MOZ_METHOD_COMPETITORS) {
        expect(MOZ_JSONRPC_ID_PATTERN.test(rpc.id)).toBe(true);
        expect(rpc.params).toEqual({
          data: {
            target_query: { query, scope: "domain", locale: MOZ_LOCALE },
          },
        });
        return jsonOk({
          result: {
            async_call: {
              id: "c3397e5a-ce31-42fb-8607-ed40487aea18",
              status: "pending",
              result: null,
              error: null,
            },
          },
        });
      }
      if (
        methods.filter((method) => method === MOZ_METHOD_ASYNC_LOOKUP)
          .length === 1
      ) {
        return jsonOk({
          result: {
            async_call: {
              id: "c3397e5a-ce31-42fb-8607-ed40487aea18",
              status: "processing",
              result: null,
              error: null,
            },
          },
        });
      }
      return jsonOk({
        result: {
          async_call: {
            id: "c3397e5a-ce31-42fb-8607-ed40487aea18",
            status: "complete",
            result: {
              competitors: [
                { domain: "a.example", relevance: 20 },
                { domain: "b.example", relevance: 10 },
              ],
            },
            error: null,
          },
        },
      });
    });
    const first = await fetchMozCompetitors(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    const second = await fetchMozCompetitors(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    expect(first.rowsCharged).toBe(4);
    expect(first.competitors.rows).toHaveLength(2);
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(store.monthRowsUsed(month)).toBe(4);
    expect(methods[0]).toBe(MOZ_METHOD_COMPETITORS);
    expect(methods.slice(1)).toEqual([
      MOZ_METHOD_ASYNC_LOOKUP,
      MOZ_METHOD_ASYNC_LOOKUP,
    ]);
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  it("does not cache or count a failed competitor job", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      const rpc = readRpc(init);
      if (rpc.method === MOZ_METHOD_COMPETITORS) {
        return jsonOk({
          result: {
            async_call: {
              id: "18e5de71-af54-490d-8eb1-0596a4f68121",
              status: "complete",
              result: null,
              error: { code: -32653, message: "job failed" },
            },
          },
        });
      }
      throw new Error("lookup should not run");
    });
    await expect(
      fetchMozCompetitors("thankfulvibe.com", "token", deps(store, fetchFn)),
    ).rejects.toThrow(/job failed/);
    expect(
      await store.get(mozCacheKey("competitors", query, month)),
    ).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
  });

  it("charges N times intersect results and skips a pull with no competitors", async () => {
    const store = memoryMozStore();
    await expect(
      fetchMozIntersect("thankfulvibe.com", "token", deps(store, vi.fn()), []),
    ).rejects.toThrow(/Need competitors/);
    expect(store.monthRowsUsed(month)).toBe(0);
    const captured: { rpc?: ReturnType<typeof readRpc> } = {};
    const fetchFn = vi.fn(async (_url: string, init?: RequestInit) => {
      captured.rpc = readRpc(init);
      return jsonOk({
        result: {
          is_linking_to: [{ query: "a.example", scope: "domain" }],
          not_linking_to: [{ query, scope: "domain" }],
          link_intersects: [{ page: "one.example/" }, { page: "two.example/" }],
        },
      });
    });
    const result = await fetchMozIntersect(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
      ["a.example"],
    );
    expect(result.rowsCharged).toBe(4);
    expect(result.intersect.rows).toHaveLength(2);
    const request = captured.rpc;
    if (!request) throw new Error("missing rpc");
    expect(request.method).toBe(MOZ_METHOD_INTERSECT);
    expect(MOZ_JSONRPC_ID_PATTERN.test(request.id)).toBe(true);
    expect(request.id).not.toBe(mozCacheKey("intersect", query, month));
    expect(MOZ_METHOD_TOP_PAGES).toBe("data.site.top-page.list");
    expect(MOZ_METHOD_RANKING_COUNT).toBe("data.site.ranking-keyword.count");
    expect(MOZ_METHOD_RANKING_LIST).toBe("data.site.ranking-keyword.list");
    expect(MOZ_ROW_COST.competitors).toBe(MOZ_COMPETITOR_RESERVE);
    expect(MOZ_ROW_COST.rankingCount + MOZ_ROW_COST.rankingList).toBe(26);
    expect(MOZ_LIST_LIMIT).toBe(25);
  });
});
