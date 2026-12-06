import { describe, expect, it, vi } from "vitest";
import {
  cacheMonth,
  mozCacheReadMonths,
  utcMonth,
  memoryMozStore,
  mozCacheKey,
} from "./moz";
import { fetchMozSiteMetrics } from "./moz-fetch";
import { readMozCachedEntry, MOZ_CACHE_TIME_ZONE } from "./moz-cache-month";

const site = "https://thankfulvibe.com/";
const sevenPmEtDec31 = new Date("2027-01-01T00:00:00.000Z");
const justBeforeSevenPm = new Date("2026-12-31T23:59:59.000Z");
const midnightEtJan1 = new Date("2027-01-01T05:00:00.000Z");

function deps(
  store: ReturnType<typeof memoryMozStore>,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
  now: Date,
) {
  return {
    fetch: fetchFn,
    store,
    throttle: { lastRequestAtMs: null as number | null },
    now: () => now,
    sleep: async () => undefined,
    cap: 2500,
    minIntervalMs: 0,
  };
}

describe("Moz cache months use America/New_York", () => {
  it("stays on the December key at 7 PM ET on Dec 31, when UTC rolls to January", () => {
    expect(MOZ_CACHE_TIME_ZONE).toBe("America/New_York");
    expect(utcMonth(sevenPmEtDec31)).toBe("2027-01");
    expect(cacheMonth(sevenPmEtDec31)).toBe("2026-12");
    expect(mozCacheReadMonths(sevenPmEtDec31)).toEqual(["2026-12", "2027-01"]);
    expect(utcMonth(justBeforeSevenPm)).toBe("2026-12");
    expect(cacheMonth(justBeforeSevenPm)).toBe("2026-12");
    expect(cacheMonth(midnightEtJan1)).toBe("2027-01");
    expect(utcMonth(midnightEtJan1)).toBe("2027-01");
  });

  it("reads the existing December cache at 7 PM ET without a new pull", async () => {
    const store = memoryMozStore();
    await store.set({
      key: mozCacheKey("site", site, "2026-12"),
      month: "2026-12",
      pulledAt: "2026-12-05T21:00:00.000Z",
      rowsCharged: 1,
      payload: { result: { domain_authority: 4 } },
    });
    const fetchFn = vi.fn(async () => {
      throw new Error("must not re-pull to fill a renamed key");
    });
    const peeked = await readMozCachedEntry(
      store,
      (month) => mozCacheKey("site", site, month),
      sevenPmEtDec31,
    );
    expect(peeked?.month).toBe("2026-12");
    const result = await fetchMozSiteMetrics(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn, sevenPmEtDec31),
    );
    expect(result.fromCache).toBe(true);
    expect(result.rowsCharged).toBe(0);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("writes new pulls to the ET month key, not the UTC January key", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(
      async () =>
        new Response(JSON.stringify({ result: { domain_authority: 4 } }), {
          status: 200,
        }),
    );
    const result = await fetchMozSiteMetrics(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn, sevenPmEtDec31),
    );
    expect(result.fromCache).toBe(false);
    expect(
      await store.get(mozCacheKey("site", site, "2026-12")),
    ).not.toBeNull();
    expect(await store.get(mozCacheKey("site", site, "2027-01"))).toBeNull();
    expect(store.monthRowsUsed("2026-12")).toBeGreaterThan(0);
    expect(store.monthRowsUsed("2027-01")).toBe(0);
  });
});
