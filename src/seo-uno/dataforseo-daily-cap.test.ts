import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppError } from "@/server/lib/errors";
import {
  DATAFORSEO_DAILY_CAP_MESSAGE,
  DATAFORSEO_DAILY_CAP_USD_DEFAULT,
  assertLiveDataforseoDailyCap,
  capKvKey,
  costUsdFromDataforseoEnvelope,
  isDataforseoSandboxUrl,
  parseDataforseoDailyCapUsd,
  recordLiveDataforseoSpend,
  resetDataforseoDailyCapStoreCacheForTests,
  utcDateKey,
  type DataforseoDailyCapStore,
} from "./dataforseo-daily-cap";

function memoryStore(): DataforseoDailyCapStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (key) => map.get(key) ?? null,
    put: async (key, value) => {
      map.set(key, value);
    },
  };
}

const noonUtc = () => new Date("2026-12-05T12:00:00Z");

function deps(options: {
  cap?: string;
  store: DataforseoDailyCapStore | null;
  now?: () => Date;
}) {
  return {
    readEnv: async () => options.cap,
    store: options.store,
    now: options.now ?? noonUtc,
  };
}

beforeEach(() => resetDataforseoDailyCapStoreCacheForTests());
afterEach(() => resetDataforseoDailyCapStoreCacheForTests());

describe("parseDataforseoDailyCapUsd", () => {
  it("defaults to $2 when unset, empty, or not a number", () => {
    expect(parseDataforseoDailyCapUsd(undefined)).toBe(
      DATAFORSEO_DAILY_CAP_USD_DEFAULT,
    );
    expect(parseDataforseoDailyCapUsd("")).toBe(2);
    expect(parseDataforseoDailyCapUsd("nope")).toBe(2);
  });

  it("is disabled for off / 0 / unlimited", () => {
    expect(parseDataforseoDailyCapUsd("off")).toBeNull();
    expect(parseDataforseoDailyCapUsd("0")).toBeNull();
    expect(parseDataforseoDailyCapUsd("unlimited")).toBeNull();
  });

  it("reads a custom positive cap", () => {
    expect(parseDataforseoDailyCapUsd("5.5")).toBe(5.5);
  });
});

describe("costUsdFromDataforseoEnvelope", () => {
  it("sums task costs and does not invent a number when cost is missing", () => {
    expect(
      costUsdFromDataforseoEnvelope({
        tasks: [{ cost: 0.012 }, { cost: "0.004" }],
      }),
    ).toBeCloseTo(0.016);
    expect(
      costUsdFromDataforseoEnvelope({ tasks: [{ status_code: 20000 }] }),
    ).toBe(0);
    expect(costUsdFromDataforseoEnvelope(null)).toBe(0);
    expect(costUsdFromDataforseoEnvelope({ cost: 0.005 })).toBe(0.005);
  });
});

describe("sandbox detection", () => {
  it("recognises the official sandbox host", () => {
    expect(isDataforseoSandboxUrl("https://sandbox.dataforseo.com")).toBe(true);
    expect(isDataforseoSandboxUrl("https://api.dataforseo.com")).toBe(false);
    expect(isDataforseoSandboxUrl(undefined)).toBe(false);
  });
});

describe("assert + record (mocked store, no live DataForSEO calls)", () => {
  it("allows a call under the cap and records the reported cost", async () => {
    const store = memoryStore();
    const cap = deps({ cap: "2", store });
    await assertLiveDataforseoDailyCap("https://api.dataforseo.com", cap);
    await recordLiveDataforseoSpend(
      { tasks: [{ cost: 0.5 }] },
      "https://api.dataforseo.com",
      cap,
    );
    const raw = await store.get(capKvKey(utcDateKey(noonUtc())));
    expect(raw).toContain('"spentUsd":0.5');
    expect(raw).toContain('"requests":1');
  });

  it("throws daily cap reached once spend is at the cap, and makes no further write", async () => {
    const store = memoryStore();
    const cap = deps({ cap: "2", store });
    await recordLiveDataforseoSpend(
      { cost: 2 },
      "https://api.dataforseo.com",
      cap,
    );
    const writes = store.map.size;
    await expect(
      assertLiveDataforseoDailyCap("https://api.dataforseo.com", cap),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === "DATAFORSEO_DAILY_CAP" &&
        error.message.includes(DATAFORSEO_DAILY_CAP_MESSAGE)
      );
    });
    expect(store.map.size).toBe(writes);
  });

  it("resets at the next UTC day", async () => {
    const store = memoryStore();
    await recordLiveDataforseoSpend(
      { cost: 2 },
      "https://api.dataforseo.com",
      deps({ cap: "2", store, now: () => new Date("2026-12-05T23:59:00Z") }),
    );
    await expect(
      assertLiveDataforseoDailyCap(
        "https://api.dataforseo.com",
        deps({ cap: "2", store, now: () => new Date("2026-12-06T00:00:00Z") }),
      ),
    ).resolves.toBeUndefined();
  });

  it("skips the sandbox even when the cap is already spent", async () => {
    const store = memoryStore();
    const cap = deps({ cap: "2", store });
    await recordLiveDataforseoSpend(
      { cost: 2 },
      "https://api.dataforseo.com",
      cap,
    );
    await expect(
      assertLiveDataforseoDailyCap("https://sandbox.dataforseo.com", cap),
    ).resolves.toBeUndefined();
    await recordLiveDataforseoSpend(
      { cost: 99 },
      "https://sandbox.dataforseo.com",
      cap,
    );
    const raw = await store.get(capKvKey(utcDateKey(noonUtc())));
    expect(raw).toContain('"spentUsd":2');
  });

  it("does nothing when the cap is off, or when there is no store", async () => {
    const store = memoryStore();
    await assertLiveDataforseoDailyCap(
      "https://api.dataforseo.com",
      deps({ cap: "off", store }),
    );
    await recordLiveDataforseoSpend(
      { cost: 9 },
      "https://api.dataforseo.com",
      deps({ cap: "off", store }),
    );
    expect(store.map.size).toBe(0);

    await expect(
      assertLiveDataforseoDailyCap(
        "https://api.dataforseo.com",
        deps({ cap: "2", store: null }),
      ),
    ).resolves.toBeUndefined();
  });
});
