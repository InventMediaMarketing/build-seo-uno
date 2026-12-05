import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fetchKeywordsEverywhere } from "@/seo-uno/keywords-everywhere";
import { memoryMozStore } from "@/seo-uno/moz";
import { fetchMozSiteMetrics } from "@/seo-uno/moz-fetch";
import { fetchPagespeed } from "@/seo-uno/pagespeed";
import { runSerpApiSearch, type SerpApiKvStore } from "@/seo-uno/serpapi";

/**
 * Matches Workers' native fetch: a method call on any object other than
 * the global (for example `{ fetch }` then `deps.fetch()`) throws
 * "Illegal invocation". A free call (`this` undefined) or a call bound
 * to globalThis is allowed.
 */
function workersLikeFetch(
  this: unknown,
  _input: RequestInfo | URL,
  _init?: RequestInit,
): Promise<Response> {
  if (this !== globalThis && this !== undefined) {
    throw new TypeError(
      "Illegal invocation: function called with incorrect `this` reference",
    );
  }
  return Promise.resolve(
    new Response(JSON.stringify({}), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    }),
  );
}

function memorySerpStore(): SerpApiKvStore {
  const entries = new Map<string, string>();
  return {
    get(key) {
      return entries.get(key) ?? null;
    },
    put(key, value) {
      entries.set(key, value);
    },
  };
}

describe("Workers unbound fetch", () => {
  it("throws when fetch is called unbound as a method of another object", async () => {
    const deps = { fetch: workersLikeFetch };
    await expect(
      Promise.resolve().then(() => deps.fetch("https://example.com/")),
    ).rejects.toThrow(
      /Illegal invocation: function called with incorrect `this` reference/,
    );
  });

  it("allows a free call or a call bound to globalThis", async () => {
    await expect(
      workersLikeFetch("https://example.com/"),
    ).resolves.toBeInstanceOf(Response);
    await expect(
      workersLikeFetch.bind(globalThis)("https://example.com/"),
    ).resolves.toBeInstanceOf(Response);
  });

  it("lets Moz, SerpApi, PageSpeed, and Keywords Everywhere call an injected fetch without a wrong this", async () => {
    const fetchFn = workersLikeFetch;
    await expect(
      fetchPagespeed("https://thankfulvibe.com/", "mobile", { fetch: fetchFn }),
    ).resolves.toBeDefined();
    await expect(
      fetchMozSiteMetrics("thankfulvibe.com", "token", {
        fetch: fetchFn,
        store: memoryMozStore(),
        throttle: { lastRequestAtMs: null },
        cap: 2500,
      }),
    ).resolves.toBeDefined();
    await expect(
      runSerpApiSearch(
        {
          engine: "google",
          query: "thankful vibe",
          location: "United States",
          apiKey: "test-key",
        },
        { fetch: fetchFn, store: memorySerpStore(), cap: 250 },
        { flagValue: "true", capRaw: "250" },
      ),
    ).resolves.toBeDefined();
    await expect(
      fetchKeywordsEverywhere(["seo"], {
        apiKey: "test-key",
        fetchImpl: fetchFn,
      }),
    ).resolves.toBeDefined();
  });

  it("passes boundGlobalFetch from the Moz and SerpApi server functions, not an unbound fetch", () => {
    const moz = readFileSync("src/serverFunctions/seoUnoMoz.ts", "utf8");
    const serp = readFileSync("src/serverFunctions/seoUnoSerpApi.ts", "utf8");
    const psi = readFileSync("src/seo-uno/pagespeed.ts", "utf8");
    const kwe = readFileSync("src/seo-uno/keywords-everywhere.ts", "utf8");
    const gsc = readFileSync("src/server/lib/gscClient.ts", "utf8");
    const ga4 = readFileSync("src/server/lib/ga4Client.ts", "utf8");
    expect(moz).toContain("fetch: boundGlobalFetch");
    expect(serp).toContain("fetch: boundGlobalFetch");
    expect(psi).toContain("options.fetch ?? boundGlobalFetch");
    expect(kwe).toContain("options.fetchImpl ?? boundGlobalFetch");
    expect(gsc).toContain("fetch: boundGlobalFetch");
    expect(ga4).toContain("fetch: boundGlobalFetch");
    expect(moz).not.toMatch(/fetchMozSiteMetrics\([\s\S]*?\n\s*fetch,/);
    expect(serp).not.toMatch(/runSerpApiSearch\([\s\S]*?\n\s*fetch,/);
  });
});
