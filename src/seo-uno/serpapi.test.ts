import { describe, expect, it, vi } from "vitest";
import {
  SERPAPI_CAP_REACHED,
  SERPAPI_ENDPOINT,
  SERPAPI_MONTHLY_CAP_DEFAULT,
  SERPAPI_NOT_CONNECTED_FLAG_OFF,
  SERPAPI_PROVIDER,
  cacheKey,
  getSerpApiConnectionStatus,
  parseGoogleRows,
  parseMonthlySearchCap,
  runSerpApiSearch,
  usageKey,
  type SerpApiKvStore,
} from "./serpapi";
import {
  SERPAPI_ENGINES,
  SERPAPI_ENGINE_PARAMS,
  buildSerpApiSearchParams,
} from "./serpapi-constants";
import { parseCommerceRows } from "./serpapi-parse";

function memorySerpApiStore(): SerpApiKvStore & {
  entries: Map<string, string>;
} {
  const entries = new Map<string, string>();
  return {
    entries,
    get(key) {
      return entries.get(key) ?? null;
    },
    put(key, value) {
      entries.set(key, value);
    },
  };
}

const now = () => new Date("2026-12-04T22:58:00.000Z");
const month = "2026-12";

function jsonOk(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status });
}

describe("SerpApi connection and cap", () => {
  it("stays flagged off without a key and does not invent data", () => {
    expect(getSerpApiConnectionStatus({})).toMatchObject({
      connected: false,
      flaggedOn: false,
      hasKey: false,
      pulledAt: null,
      reason: SERPAPI_NOT_CONNECTED_FLAG_OFF,
      monthlyCap: SERPAPI_MONTHLY_CAP_DEFAULT,
      searchesLeft: 250,
    });
  });

  it("defaults the monthly cap to 250 and falls back on a bad value", () => {
    expect(parseMonthlySearchCap(undefined)).toBe(250);
    expect(parseMonthlySearchCap("")).toBe(250);
    expect(parseMonthlySearchCap("250")).toBe(250);
    expect(parseMonthlySearchCap("nope")).toBe(250);
    expect(parseMonthlySearchCap("-3")).toBe(250);
  });
});

describe("parseGoogleRows", () => {
  it("labels organic and feature rows with source, provider and pulledAt and invents nothing", () => {
    const pulledAt = now().toISOString();
    const rows = parseGoogleRows(
      {
        organic_results: [
          {
            position: 1,
            title: "Thankful Vibe",
            link: "https://thankfulvibe.com/",
            snippet: "Shirts",
          },
        ],
        ai_overview: { title: "Overview", snippet: "A brand of tees" },
        answer_box: {
          title: "Snippet",
          snippet: "Featured",
          link: "https://example.com",
        },
        related_questions: [
          { question: "What is Thankful Vibe?", snippet: "A shop" },
        ],
        local_results: { places: [{ title: "Shop", address: "US" }] },
      },
      pulledAt,
    );
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.source).toBe(
        "SerpApi Search API https://serpapi.com/search.json",
      );
      expect(row.provider).toBe(SERPAPI_PROVIDER);
      expect(row.pulledAt).toBe(pulledAt);
    }
    expect(parseGoogleRows({}, pulledAt)).toEqual([]);
    expect(parseGoogleRows(null, pulledAt)).toEqual([]);
    const organic = parseGoogleRows(
      {
        organic_results: [
          {
            position: "3",
            title: "Thankful Vibe shirts",
            link: "https://thankfulvibe.com/collections/all",
            displayed_link: "https://thankfulvibe.com › collections",
            snippet: "Shop tees",
          },
        ],
      },
      pulledAt,
    );
    expect(organic[0]).toMatchObject({
      kind: "organic",
      position: 3,
      title: "Thankful Vibe shirts",
      link: "https://thankfulvibe.com/collections/all",
      displayedLink: "https://thankfulvibe.com › collections",
      snippet: "Shop tees",
    });
  });
});

describe("parseCommerceRows", () => {
  it("parses shopping rows with provenance and no invented prices", () => {
    const pulledAt = now().toISOString();
    const rows = parseCommerceRows(
      "google_shopping",
      {
        shopping_results: [
          {
            position: 1,
            title: "Tee",
            link: "https://thankfulvibe.com/",
            price: "$24",
          },
        ],
      },
      pulledAt,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: "commerce",
      engine: "google_shopping",
      title: "Tee",
      price: "$24",
      pulledAt,
      provider: "SerpApi",
    });
    expect(parseCommerceRows("amazon", {}, pulledAt)).toEqual([]);
  });
});

describe("runSerpApiSearch cache, cap and flag", () => {
  it("does not call the network when the flag is off", async () => {
    const fetchFn = vi.fn(async () => jsonOk({}));
    const result = await runSerpApiSearch(
      {
        engine: "google",
        query: "thankful vibe",
        location: "United States",
        apiKey: "",
      },
      { fetch: fetchFn, store: memorySerpApiStore(), now, cap: 250 },
      { flagValue: "", capRaw: "250" },
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.rows).toEqual([]);
    expect(result.reason).toBe(SERPAPI_NOT_CONNECTED_FLAG_OFF);
    expect(result.pulledAt).toBeNull();
  });

  it("serves a 24h cache hit without counting against the cap", async () => {
    const store = memorySerpApiStore();
    const pulledAt = "2026-12-04T10:00:00.000Z";
    const rows = parseGoogleRows(
      {
        organic_results: [
          { position: 1, title: "Cached", link: "https://thankfulvibe.com/" },
        ],
      },
      pulledAt,
    );
    await store.put(
      cacheKey("google", "thankful vibe", "United States"),
      JSON.stringify({ pulledAt, rows }),
    );
    await store.put(usageKey(month), "7");
    const fetchFn = vi.fn(async () => jsonOk({}));
    const result = await runSerpApiSearch(
      {
        engine: "google",
        query: "thankful vibe",
        location: "United States",
        apiKey: "secret",
      },
      { fetch: fetchFn, store, now, cap: 250 },
      { flagValue: "1", capRaw: "250" },
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result.ok).toBe(true);
    expect(result.fromCache).toBe(true);
    expect(result.searchesUsed).toBe(7);
    expect(result.searchesLeft).toBe(243);
    expect(result.rows[0]?.kind).toBe("organic");
    expect(result.pulledAt).toBe(pulledAt);
  });

  it("refuses at the cap before any live call", async () => {
    const store = memorySerpApiStore();
    await store.put(usageKey(month), "250");
    const fetchFn = vi.fn(async () =>
      jsonOk({ organic_results: [{ title: "nope" }] }),
    );
    const result = await runSerpApiSearch(
      {
        engine: "google_shopping",
        query: "thankful vibe tee",
        location: "United States",
        apiKey: "secret",
      },
      { fetch: fetchFn, store, now, cap: 250 },
      { flagValue: "on", capRaw: "250" },
    );
    expect(fetchFn).not.toHaveBeenCalled();
    expect(result.ok).toBe(false);
    expect(result.blocked).toBe(true);
    expect(result.rows).toEqual([]);
    expect(result.reason).toContain(SERPAPI_CAP_REACHED);
    expect(result.searchesUsed).toBe(250);
    expect(result.searchesLeft).toBe(0);
  });

  it("increments usage only after a live call and does not put the key in the result", async () => {
    const store = memorySerpApiStore();
    let calledUrl: string | undefined;
    const fetchFn = vi.fn(async (input: string) => {
      calledUrl = input;
      return jsonOk({
        organic_results: [
          {
            position: 2,
            title: "Live",
            link: "https://thankfulvibe.com/",
            snippet: "ok",
          },
        ],
      });
    });
    const result = await runSerpApiSearch(
      {
        engine: "google",
        query: "thankful vibe",
        location: "United States",
        apiKey: "secret-key-value",
      },
      { fetch: fetchFn, store, now, cap: 250 },
      { flagValue: "true", capRaw: "250" },
    );
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(calledUrl).toContain(SERPAPI_ENDPOINT);
    expect(result.ok).toBe(true);
    expect(result.fromCache).toBe(false);
    expect(result.searchesUsed).toBe(1);
    expect(result.searchesLeft).toBe(249);
    expect(result.rows).toHaveLength(1);
    expect(JSON.stringify(result)).not.toContain("secret-key-value");
  });
});

describe("per-engine SerpApi parameter map", () => {
  it("maps the query to each dropdown engine's official parameter and sends location only when supported", () => {
    expect(Object.keys(SERPAPI_ENGINE_PARAMS)).toEqual([...SERPAPI_ENGINES]);

    expect(SERPAPI_ENGINE_PARAMS).toEqual({
      google: { queryParam: "q", supportsLocation: true },
      google_shopping: { queryParam: "q", supportsLocation: true },
      amazon: { queryParam: "k", supportsLocation: false },
      walmart: { queryParam: "query", supportsLocation: false },
      ebay: { queryParam: "_nkw", supportsLocation: false },
    });

    const location = "United States";
    const query = "thankful vibe";
    for (const engine of SERPAPI_ENGINES) {
      const params = buildSerpApiSearchParams({ engine, query, location });
      const spec = SERPAPI_ENGINE_PARAMS[engine];
      expect(params.get("engine")).toBe(engine);
      expect(params.get(spec.queryParam)).toBe(query);
      // Never send the wrong query keys.
      for (const key of ["q", "k", "query", "_nkw"] as const) {
        if (key !== spec.queryParam) expect(params.get(key)).toBeNull();
      }
      if (spec.supportsLocation) {
        expect(params.get("location")).toBe(location);
      } else {
        expect(params.get("location")).toBeNull();
        expect(params.get("gl")).toBeNull();
      }
    }

    const noLoc = buildSerpApiSearchParams({
      engine: "google",
      query,
      location: "  ",
    });
    expect(noLoc.get("location")).toBeNull();
  });
});

describe("failed SerpApi calls do not increment Used or write the cache", () => {
  const connected = { flagValue: "true", capRaw: "250" } as const;

  async function runFailed(
    store: ReturnType<typeof memorySerpApiStore>,
    response: Response,
  ) {
    return runSerpApiSearch(
      {
        engine: "amazon",
        query: "thankful vibe",
        location: "United States",
        apiKey: "secret-key-value",
      },
      {
        fetch: vi.fn(async () => response),
        store,
        now,
        cap: 250,
      },
      connected,
    );
  }

  it("does not increment usage or cache on HTTP 400 or an error body", async () => {
    const store400 = memorySerpApiStore();
    const http400 = await runFailed(
      store400,
      jsonOk({ error: "Missing query `k` or `node` parameter." }, 400),
    );
    expect(http400.ok).toBe(false);
    expect(http400.searchesUsed).toBe(0);
    expect(http400.rows).toEqual([]);
    expect(store400.entries.size).toBe(0);
    expect(
      store400.entries.get(
        cacheKey("amazon", "thankful vibe", "United States"),
      ),
    ).toBeUndefined();
    expect(store400.entries.get(usageKey(month))).toBeUndefined();

    const storeBody = memorySerpApiStore();
    const errorBody = await runFailed(
      storeBody,
      jsonOk({ error: "Your searches have expired." }, 200),
    );
    expect(errorBody.ok).toBe(false);
    expect(errorBody.searchesUsed).toBe(0);
    expect(storeBody.entries.size).toBe(0);
  });
});
