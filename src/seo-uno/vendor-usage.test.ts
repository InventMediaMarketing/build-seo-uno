import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { memoryMozStore, mozCacheKey } from "./moz";
import { loadVendorQuota } from "./moz-quota-load";
import { loadVendorUsage } from "./vendor-usage-load";
import {
  buildDataforseoUsage,
  buildMozUsage,
  buildSerpApiUsage,
  formatUsageAmount,
  usagePercent,
  vendorUsageSummary,
} from "./vendor-usage";

describe("vendor usage views", () => {
  it("shows used, cap, and left from stored ledger figures", () => {
    const moz = buildMozUsage({
      month: "2026-12",
      cap: 2500,
      used: 133,
      storeAvailable: true,
      vendorQuota: {
        used: 164,
        allotted: 3000,
        remaining: 2836,
        asOf: "2026-12-05T21:26:54.287Z",
        source: "stored Moz quota.lookup",
      },
    });
    expect(moz.used).toBe(133);
    expect(moz.cap).toBe(2500);
    expect(moz.left).toBe(2367);
    expect(vendorUsageSummary(moz)).toBe("133 used / 2500 cap (2367 left)");
    expect(moz.vendorQuota?.used).toBe(164);
    expect(usagePercent(133, 2500)).toBeCloseTo(5.32, 2);
  });

  it("does not invent used or left when the store is missing", () => {
    const moz = buildMozUsage({
      month: "2026-12",
      cap: 2500,
      used: 0,
      storeAvailable: false,
    });
    expect(moz.used).toBeNull();
    expect(moz.left).toBeNull();
    expect(moz.cap).toBe(2500);
    expect(vendorUsageSummary(moz)).toBe("— used / 2500 cap (— left)");
    expect(usagePercent(moz.used, moz.cap)).toBeNull();

    const serp = buildSerpApiUsage({
      month: "2026-12",
      cap: 250,
      used: 0,
      storeAvailable: false,
    });
    expect(serp.used).toBeNull();
    expect(serp.left).toBeNull();

    const dfs = buildDataforseoUsage({
      date: "2026-12-05",
      cap: 2,
      used: 0,
      storeAvailable: false,
    });
    expect(dfs.used).toBeNull();
    expect(dfs.left).toBeNull();
    expect(formatUsageAmount(2, "usd")).toBe("$2.00");
    expect(vendorUsageSummary(dfs)).toBe("— spent / $2.00 cap (— left)");
  });
});

describe("vendor usage loaders stay offline", () => {
  it("reads Moz, SerpApi, and DataForSEO stores without calling a vendor client", async () => {
    const fetchFn = vi.fn(async () => {
      throw new Error("vendor clients must not run when rendering gauges");
    });
    const moz = memoryMozStore();
    await moz.set({
      key: mozCacheKey("site", "https://thankfulvibe.com/", "2026-12"),
      month: "2026-12",
      pulledAt: "2026-12-05T21:00:00.000Z",
      rowsCharged: 1,
      payload: {},
    });
    const serp = new Map<string, string>([["serpapi:usage:2026-12", "7"]]);
    const dfs = new Map<string, string>([
      [
        "seo-uno/dataforseo-daily-cap/2026-12-05",
        JSON.stringify({
          date: "2026-12-05",
          spentUsd: 0.25,
          requests: 3,
        }),
      ],
    ]);
    const usage = await loadVendorUsage({
      now: new Date("2026-12-05T22:00:00.000Z"),
      mozStore: moz,
      mozCapRaw: "2500",
      serpStore: { get: async (key) => serp.get(key) ?? null },
      serpCapRaw: "250",
      dataforseoStore: {
        get: async (key) => dfs.get(key) ?? null,
        put: async () => {
          throw new Error("gauges must not write spend");
        },
      },
      dataforseoCapRaw: "2",
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(usage.moz.used).toBe(1);
    expect(usage.moz.cap).toBe(2500);
    expect(usage.moz.left).toBe(2499);
    expect(usage.serpapi.used).toBe(7);
    expect(usage.serpapi.cap).toBe(250);
    expect(usage.serpapi.left).toBe(243);
    expect(usage.dataforseo.used).toBe(0.25);
    expect(usage.dataforseo.cap).toBe(2);
    expect(usage.dataforseo.left).toBe(1.75);
  });

  it("leaves used unknown when a store is missing and does not invent 0", async () => {
    const fetchFn = vi.fn();
    const usage = await loadVendorUsage({
      now: new Date("2026-12-05T22:00:00.000Z"),
      mozStore: null,
      mozCapRaw: "2500",
      serpStore: null,
      serpCapRaw: "250",
      dataforseoStore: null,
      dataforseoCapRaw: "2",
    });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(usage.moz.used).toBeNull();
    expect(usage.moz.left).toBeNull();
    expect(usage.serpapi.used).toBeNull();
    expect(usage.dataforseo.used).toBeNull();
    expect(usage.moz.cap).toBe(2500);
    expect(usage.serpapi.cap).toBe(250);
    expect(usage.dataforseo.cap).toBe(2);
  });

  it("shows — when a SerpApi or DataForSEO key is missing, and 0 with as-of when a stored 0 is present", async () => {
    const missing = await loadVendorUsage({
      now: new Date("2026-12-05T22:00:00.000Z"),
      mozStore: memoryMozStore(),
      mozCapRaw: "2500",
      serpStore: { get: async () => null },
      serpCapRaw: "250",
      dataforseoStore: {
        get: async () => null,
        put: async () => undefined,
      },
      dataforseoCapRaw: "2",
    });
    expect(missing.moz.used).toBe(0);
    expect(missing.serpapi.used).toBeNull();
    expect(missing.serpapi.left).toBeNull();
    expect(missing.serpapi.asOf).toBeNull();
    expect(vendorUsageSummary(missing.serpapi)).toBe(
      "— used / 250 cap (— left)",
    );
    expect(missing.dataforseo.used).toBeNull();
    expect(missing.dataforseo.left).toBeNull();
    expect(vendorUsageSummary(missing.dataforseo)).toBe(
      "— spent / $2.00 cap (— left)",
    );

    const asOf = "2026-12-05T22:00:00.000Z";
    const storedZero = await loadVendorUsage({
      now: new Date(asOf),
      mozStore: memoryMozStore(),
      mozCapRaw: "2500",
      serpStore: {
        get: async () => JSON.stringify({ used: 0, asOf }),
      },
      serpCapRaw: "250",
      dataforseoStore: {
        get: async () =>
          JSON.stringify({
            date: "2026-12-05",
            spentUsd: 0,
            requests: 0,
            asOf,
          }),
        put: async () => undefined,
      },
      dataforseoCapRaw: "2",
    });
    expect(storedZero.serpapi.used).toBe(0);
    expect(storedZero.serpapi.left).toBe(250);
    expect(storedZero.serpapi.asOf).toBe(asOf);
    expect(vendorUsageSummary(storedZero.serpapi)).toBe(
      "0 used / 250 cap (250 left)",
    );
    expect(storedZero.dataforseo.used).toBe(0);
    expect(storedZero.dataforseo.left).toBe(2);
    expect(storedZero.dataforseo.asOf).toBe(asOf);
    expect(vendorUsageSummary(storedZero.dataforseo)).toBe(
      "$0.00 spent / $2.00 cap ($2.00 left)",
    );
  });

  it("reads a stored Moz quota.lookup and never fetches a new one", async () => {
    const store = memoryMozStore();
    const withQuota = Object.assign(store, {
      async getQuota() {
        return {
          path: "api.data.rows",
          pulledAt: "2026-12-05T16:14:28.000Z",
          quota: {
            path: "api.data.rows",
            allotted: 3000,
            used: 164,
            remaining: 2836,
            overage: false,
            reset: "monthly",
            periodStart: 1764547200,
            periodReset: 1767225600,
          },
        };
      },
      async setQuota() {
        throw new Error("gauges must not write quota");
      },
    });
    const fetchFn = vi.fn();
    const stored = await loadVendorQuota({ store: withQuota });
    expect(fetchFn).not.toHaveBeenCalled();
    expect(stored.dataQuota?.quota.used).toBe(164);
    expect(stored.dataQuota?.quota.allotted).toBe(3000);
    expect(stored.dataQuota?.pulledAt).toBe("2026-12-05T16:14:28.000Z");
  });
});

describe("pages render gauges from the cache-only loader", () => {
  it("the Moz hub no longer live-pulls quota or index on load", () => {
    const source = readFileSync("src/serverFunctions/seoUnoMoz.ts", "utf8");
    expect(source).toContain("loadVendorQuota");
    expect(source).not.toContain("fetchMozQuota");
    expect(source).not.toContain("fetchMozIndex");
    expect(source).not.toContain("setQuota");
  });

  it("the shared panel and pages do not invent a zero for missing usage", () => {
    const panel = readFileSync("src/seo-uno/vendor-usage-panel.tsx", "utf8");
    const loader = readFileSync("src/seo-uno/vendor-usage-load.ts", "utf8");
    expect(panel).toContain("VendorUsagePanel");
    expect(panel).toContain("vendorUsageSummary");
    expect(loader).not.toContain("api.moz.com");
    expect(loader).not.toContain("serpapi.com");
    expect(loader).not.toContain("account.json");
    expect(loader).not.toContain("dataforseo.com");
    expect(loader).not.toContain("fetchMozQuota");
    expect(loader).not.toContain("boundGlobalFetch");
  });
});
