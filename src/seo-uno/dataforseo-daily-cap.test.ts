import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppError } from "@/server/lib/errors";
import {
  DATAFORSEO_DAILY_CAP_MESSAGE,
  DATAFORSEO_DAILY_CAP_UNAVAILABLE_MESSAGE,
  DATAFORSEO_DAILY_CAP_USD_DEFAULT,
  costUsdFromDataforseoEnvelope,
  isDataforseoSandboxUrl,
  parseDataforseoDailyCapUsd,
  readDataforseoDailySpend,
  reserveLiveDataforseoSpend,
  resetDataforseoDailyCapStoreCacheForTests,
  rollbackLiveDataforseoReservation,
  settleLiveDataforseoReservation,
  utcDateKey,
} from "./dataforseo-daily-cap";
import { memoryDataforseoSpendStore } from "./dataforseo-daily-spend-store";

const noonUtc = () => new Date("2026-12-05T12:00:00Z");
const date = utcDateKey(noonUtc());

function deps(options: {
  cap?: string;
  store: ReturnType<typeof memoryDataforseoSpendStore> | null;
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

describe("fail-closed spend ledger (no live DataForSEO calls)", () => {
  it("fails closed when the spend store is missing and does not pull", async () => {
    const fetchFn = vi.fn();
    await expect(
      reserveLiveDataforseoSpend(
        0.1,
        "https://api.dataforseo.com",
        deps({ cap: "2", store: null }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === "DATAFORSEO_DAILY_CAP_UNAVAILABLE" &&
        error.message.includes(DATAFORSEO_DAILY_CAP_UNAVAILABLE_MESSAGE)
      );
    });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fails closed when a stored spend row cannot be read or parsed", async () => {
    const fetchFn = vi.fn();
    const store = memoryDataforseoSpendStore();
    store.getDay = async () => {
      throw new Error("row is truncated");
    };
    store.reserve = async () => {
      throw new Error("row is truncated");
    };
    await expect(
      reserveLiveDataforseoSpend(
        0.1,
        "https://api.dataforseo.com",
        deps({ cap: "2", store }),
      ),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === "DATAFORSEO_DAILY_CAP_UNAVAILABLE" &&
        error.message.includes("row is truncated")
      );
    });
    expect(fetchFn).not.toHaveBeenCalled();
    const view = await readDataforseoDailySpend(deps({ cap: "2", store }));
    expect(view.spentUsd).toBeNull();
    expect(view.storeAvailable).toBe(false);
  });

  it("treats a missing day on a readable store as $0 spent and allows a pull under the cap", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "2", store });
    const view = await readDataforseoDailySpend(cap);
    expect(view.spentUsd).toBe(0);
    expect(view.storeAvailable).toBe(true);
    const reservation = await reserveLiveDataforseoSpend(
      0.1,
      "https://api.dataforseo.com",
      cap,
    );
    expect(reservation.kind).toBe("reserved");
    await settleLiveDataforseoReservation(
      reservation,
      0.05,
      "https://api.dataforseo.com",
      cap,
    );
    expect(store.days.get(date)?.spentUsd).toBeCloseTo(0.05);
    expect(store.days.get(date)?.reservedUsd).toBe(0);
    expect(store.days.get(date)?.requests).toBe(1);
  });
});

describe("atomic reserve, settle, and rollback (no live DataForSEO calls)", () => {
  it("allows a call under the cap, reserves the estimate, and settles the actual cost", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "2", store });
    const reservation = await reserveLiveDataforseoSpend(
      0.5,
      "https://api.dataforseo.com",
      cap,
    );
    expect(store.days.get(date)?.reservedUsd).toBeCloseTo(0.5);
    expect(store.days.get(date)?.spentUsd).toBe(0);
    await settleLiveDataforseoReservation(
      reservation,
      0.2,
      "https://api.dataforseo.com",
      cap,
    );
    expect(store.days.get(date)?.spentUsd).toBeCloseTo(0.2);
    expect(store.days.get(date)?.reservedUsd).toBe(0);
    expect(store.days.get(date)?.requests).toBe(1);
  });

  it("throws daily cap reached once committed spend is at the cap, and makes no further reservation", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "2", store });
    const first = await reserveLiveDataforseoSpend(
      2,
      "https://api.dataforseo.com",
      cap,
    );
    await settleLiveDataforseoReservation(
      first,
      2,
      "https://api.dataforseo.com",
      cap,
    );
    const reservations = store.reservations.size;
    await expect(
      reserveLiveDataforseoSpend(0.1, "https://api.dataforseo.com", cap),
    ).rejects.toSatisfy((error: unknown) => {
      return (
        error instanceof AppError &&
        error.code === "DATAFORSEO_DAILY_CAP" &&
        error.message.includes(DATAFORSEO_DAILY_CAP_MESSAGE)
      );
    });
    expect(store.reservations.size).toBe(reservations);
  });

  it("does not let concurrent reservations overshoot the cap", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "2", store });
    const seed = await reserveLiveDataforseoSpend(
      1.2,
      "https://api.dataforseo.com",
      cap,
    );
    await settleLiveDataforseoReservation(
      seed,
      1.2,
      "https://api.dataforseo.com",
      cap,
    );
    const results = await Promise.allSettled([
      reserveLiveDataforseoSpend(0.6, "https://api.dataforseo.com", cap),
      reserveLiveDataforseoSpend(0.6, "https://api.dataforseo.com", cap),
    ]);
    const reserved = results.filter((result) => result.status === "fulfilled");
    const rejected = results.filter((result) => result.status === "rejected");
    expect(reserved).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const failure = rejected[0];
    expect(failure?.status).toBe("rejected");
    if (
      failure?.status !== "rejected" ||
      !(failure.reason instanceof AppError)
    ) {
      throw new Error("expected a DATAFORSEO_DAILY_CAP AppError");
    }
    expect(failure.reason.code).toBe("DATAFORSEO_DAILY_CAP");
    const day = store.days.get(date);
    expect(day?.spentUsd).toBeCloseTo(1.2);
    expect(day?.reservedUsd).toBeCloseTo(0.6);
    expect((day?.spentUsd ?? 0) + (day?.reservedUsd ?? 0)).toBeLessThanOrEqual(
      2,
    );
  });

  it("rolls back a reservation so a failed call never counts", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "2", store });
    const reservation = await reserveLiveDataforseoSpend(
      0.4,
      "https://api.dataforseo.com",
      cap,
    );
    expect(store.days.get(date)?.reservedUsd).toBeCloseTo(0.4);
    await rollbackLiveDataforseoReservation(
      reservation,
      "https://api.dataforseo.com",
      cap,
    );
    expect(store.days.get(date)?.spentUsd).toBe(0);
    expect(store.days.get(date)?.reservedUsd).toBe(0);
    expect(store.days.get(date)?.requests).toBe(0);
    const again = await reserveLiveDataforseoSpend(
      2,
      "https://api.dataforseo.com",
      cap,
    );
    expect(again.kind).toBe("reserved");
  });

  it("resets at the next UTC day", async () => {
    const store = memoryDataforseoSpendStore();
    const first = await reserveLiveDataforseoSpend(
      2,
      "https://api.dataforseo.com",
      deps({ cap: "2", store, now: () => new Date("2026-12-05T23:59:00Z") }),
    );
    await settleLiveDataforseoReservation(
      first,
      2,
      "https://api.dataforseo.com",
      deps({ cap: "2", store, now: () => new Date("2026-12-05T23:59:00Z") }),
    );
    await expect(
      reserveLiveDataforseoSpend(
        0.1,
        "https://api.dataforseo.com",
        deps({ cap: "2", store, now: () => new Date("2026-12-06T00:00:00Z") }),
      ),
    ).resolves.toMatchObject({ kind: "reserved" });
  });

  it("skips the sandbox even when the cap is already spent", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "2", store });
    const first = await reserveLiveDataforseoSpend(
      2,
      "https://api.dataforseo.com",
      cap,
    );
    await settleLiveDataforseoReservation(
      first,
      2,
      "https://api.dataforseo.com",
      cap,
    );
    const skipped = await reserveLiveDataforseoSpend(
      0.1,
      "https://sandbox.dataforseo.com",
      cap,
    );
    expect(skipped).toEqual({ kind: "skipped" });
    await settleLiveDataforseoReservation(
      skipped,
      99,
      "https://sandbox.dataforseo.com",
      cap,
    );
    expect(store.days.get(date)?.spentUsd).toBeCloseTo(2);
  });

  it("does nothing when the cap is off", async () => {
    const store = memoryDataforseoSpendStore();
    const cap = deps({ cap: "off", store });
    const reservation = await reserveLiveDataforseoSpend(
      0.1,
      "https://api.dataforseo.com",
      cap,
    );
    expect(reservation).toEqual({ kind: "skipped" });
    await settleLiveDataforseoReservation(
      reservation,
      9,
      "https://api.dataforseo.com",
      cap,
    );
    expect(store.days.size).toBe(0);
  });
});
