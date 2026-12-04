import { describe, expect, it } from "vitest";
import {
  KWE_ENDPOINT,
  KWE_NOT_CONNECTED,
  fetchKeywordsEverywhere,
  normalizeKeywords,
} from "./keywords-everywhere";

// All tests use a fake fetch. No live Keywords Everywhere calls are made.

function fakeFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const impl = async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(body), { status });
  };
  return { impl, calls };
}

describe("keywords everywhere adapter", () => {
  it("returns not connected and makes no request when there is no key", async () => {
    const f = fakeFetch({});
    const result = await fetchKeywordsEverywhere(["seo audit"], {
      apiKey: "",
      fetchImpl: f.impl,
    });
    expect(result.connected).toBe(false);
    if (!result.connected) expect(result.reason).toBe(KWE_NOT_CONNECTED);
    expect(f.calls).toHaveLength(0);
  });

  it("maps volume, cpc and competition from a mocked response", async () => {
    const f = fakeFetch({
      data: [
        {
          keyword: "seo audit",
          vol: 12100,
          cpc: { currency: "$", value: "9.87" },
          competition: 0.42,
          trend: [],
        },
        { keyword: "thankful shirts", vol: null, cpc: null },
      ],
      credits: 99990,
      credits_consumed: 2,
    });
    const result = await fetchKeywordsEverywhere(
      ["SEO audit", "seo audit ", "thankful shirts"],
      {
        apiKey: "test-key",
        fetchImpl: f.impl,
        now: () => new Date("2026-12-04T17:00:00Z"),
      },
    );
    expect(f.calls).toHaveLength(1);
    const call = f.calls[0];
    expect(call?.url).toBe(KWE_ENDPOINT);
    const headers = new Headers(call?.init?.headers);
    expect(headers.get("Authorization")).toBe("Bearer test-key");
    const rawBody = call?.init?.body;
    const body = new URLSearchParams(
      typeof rawBody === "string" ? rawBody : "",
    );
    expect(body.getAll("kw[]")).toEqual(["seo audit", "thankful shirts"]);
    expect(body.get("dataSource")).toBe("gkp");

    expect(result.connected).toBe(true);
    if (result.connected) {
      expect(result.provider).toBe("Keywords Everywhere");
      expect(result.pulledAt).toBe("2026-12-04T17:00:00.000Z");
      expect(result.creditsConsumed).toBe(2);
      expect(result.rows).toEqual([
        {
          keyword: "seo audit",
          volume: 12100,
          cpc: 9.87,
          currency: "$",
          competition: 0.42,
        },
        {
          keyword: "thankful shirts",
          volume: null,
          cpc: null,
          currency: null,
          competition: null,
        },
      ]);
    }
  });

  it("throws on a non-OK response instead of returning invented data", async () => {
    const f = fakeFetch({ error: "unauthorized" }, 401);
    await expect(
      fetchKeywordsEverywhere(["seo"], { apiKey: "bad", fetchImpl: f.impl }),
    ).rejects.toThrow("HTTP 401");
  });

  it("dedupes, lowercases and caps keywords at 100", () => {
    const many = Array.from({ length: 150 }, (_, i) => `kw ${i}`);
    expect(normalizeKeywords([" A ", "a", "", "B"])).toEqual(["a", "b"]);
    expect(normalizeKeywords(many)).toHaveLength(100);
  });
});
