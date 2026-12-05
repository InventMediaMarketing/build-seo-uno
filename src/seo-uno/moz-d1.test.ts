import { describe, expect, it } from "vitest";
import {
  createD1MozStore,
  type MozD1Binding,
  type MozQuotaRecord,
} from "@/seo-uno/moz-d1";
import { mozCachedView, readMozCachedView } from "@/seo-uno/moz-cached-view";
import { parseLinks } from "@/seo-uno/moz-backlinks-parse";
import { parseTopPages } from "@/seo-uno/moz-overview-parse";
import { mozCacheKey, type MozCacheEntry } from "@/seo-uno/moz";

type CacheRow = {
  cache_key: string;
  month: string;
  pulled_at: string;
  rows_charged: number;
  payload_json: string;
  source: string;
};

type LedgerRow = {
  id: string;
  month: string;
  pulled_at: string;
  rows_charged: number;
  kind: string;
  target: string;
  source: string;
  cache_key: string | null;
};

function memoryD1() {
  const cache = new Map<string, CacheRow>();
  const ledger: LedgerRow[] = [];
  const quota = new Map<string, MozQuotaRecord>();
  return {
    prepare(query: string) {
      return {
        bind(...args: unknown[]) {
          return {
            first: async () => {
              if (query.includes("FROM moz_cache")) {
                return cache.get(String(args[0])) ?? null;
              }
              if (query.includes("SUM(rows_charged)")) {
                const month = String(args[0]);
                const used = ledger
                  .filter((row) => row.month === month)
                  .reduce((sum, row) => sum + row.rows_charged, 0);
                return { used };
              }
              if (query.includes("FROM moz_quota")) {
                const record = quota.get(String(args[0]));
                if (!record) return null;
                return {
                  path: record.path,
                  pulled_at: record.pulledAt,
                  payload_json: JSON.stringify(record.quota),
                };
              }
              return null;
            },
            run: async () => {
              if (query.includes("INSERT INTO moz_cache")) {
                const row: CacheRow = {
                  cache_key: String(args[0]),
                  month: String(args[1]),
                  pulled_at: String(args[2]),
                  rows_charged: Number(args[3]),
                  payload_json: String(args[4]),
                  source: String(args[5]),
                };
                cache.set(row.cache_key, row);
              }
              if (query.includes("INSERT INTO moz_ledger")) {
                ledger.push({
                  id: String(args[0]),
                  month: String(args[1]),
                  pulled_at: String(args[2]),
                  rows_charged: Number(args[3]),
                  kind: String(args[4]),
                  target: String(args[5]),
                  source: String(args[6]),
                  cache_key: typeof args[7] === "string" ? args[7] : null,
                });
              }
              if (query.includes("INSERT INTO moz_quota")) {
                quota.set(String(args[0]), {
                  path: String(args[0]),
                  pulledAt: String(args[1]),
                  quota: JSON.parse(String(args[2])),
                });
              }
            },
            all: async () => ({ results: [] }),
          };
        },
      };
    },
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- test double
  } as MozD1Binding;
}

describe("D1 Moz cache and ledger", () => {
  it("records every paid set in the ledger and serves cache at 0 extra rows", async () => {
    const store = createD1MozStore(memoryD1());
    const key = mozCacheKey("links", "https://thankfulvibe.com/", "2026-12");
    const payload = mozCachedView("links", {
      rows: Array.from({ length: 25 }, () => ({})),
      suggestion: null,
    });
    expect(await store.monthRowsUsed("2026-12")).toBe(0);
    const entry: MozCacheEntry = {
      key,
      month: "2026-12",
      pulledAt: "2026-12-05T20:40:08.428Z",
      rowsCharged: 25,
      payload,
      source: "box-pulled",
    };
    await store.set(entry);
    expect(await store.monthRowsUsed("2026-12")).toBe(25);
    const hit = await store.get(key);
    expect(hit?.pulledAt).toBe("2026-12-05T20:40:08.428Z");
    expect(hit?.rowsCharged).toBe(25);
    expect(parseLinks(hit?.payload).rows).toHaveLength(25);
    await store.set({
      key,
      month: "2026-12",
      pulledAt: hit?.pulledAt ?? "",
      rowsCharged: 0,
      payload: hit?.payload,
    });
    expect(await store.monthRowsUsed("2026-12")).toBe(25);
  });

  it("does not increment the ledger for a zero-row cache write", async () => {
    const store = createD1MozStore(memoryD1());
    await store.set({
      key: mozCacheKey("top_pages", "https://thankfulvibe.com/", "2026-12"),
      month: "2026-12",
      pulledAt: "2026-12-05T21:02:24.759Z",
      rowsCharged: 0,
      payload: mozCachedView("top_pages", { rows: [], suggestion: null }),
    });
    expect(await store.monthRowsUsed("2026-12")).toBe(0);
  });

  it("adds a second paid pull of the same section to the ledger total", async () => {
    const store = createD1MozStore(memoryD1());
    const key = mozCacheKey("brand", "https://thankfulvibe.com/", "2026-12");
    const entry: MozCacheEntry = {
      key,
      month: "2026-12",
      pulledAt: "2026-12-05T20:23:23.556Z",
      rowsCharged: 1,
      payload: mozCachedView("brand", {
        brandAuthorityScore: 1,
        suggestion: null,
      }),
    };
    await store.set(entry);
    await store.set({ ...entry, pulledAt: "2026-12-05T21:00:00.000Z" });
    expect(await store.monthRowsUsed("2026-12")).toBe(2);
  });
});

describe("cached Moz views", () => {
  it("reads back a saved mapped view without inventing fields", () => {
    const value = {
      rows: [
        {
          page: "https://thankfulvibe.com/",
          title: "Home",
          pageAuthority: 40,
          linkingDomains: 1,
          externalLinkingPages: 1,
          httpCode: 200,
          lastCrawled: "2026-12-01",
        },
      ],
      suggestion: null,
    };
    expect(
      readMozCachedView(mozCachedView("top_pages", value), "top_pages"),
    ).toEqual(value);
    expect(parseTopPages(mozCachedView("top_pages", value))).toEqual(value);
    expect(parseTopPages({ result: {} }).rows).toEqual([]);
  });
});
