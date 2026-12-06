/**
 * seo.uno fork: a default-on daily DataForSEO spend cap for self-host.
 *
 * Live (non-sandbox) calls reserve an estimate in the D1 ledger first, and
 * only proceed when spent + reserved + estimate is at or under
 * DATAFORSEO_DAILY_CAP_USD (default $2). The reservation is settled to the
 * actual cost after a successful call, or rolled back if the call fails, so
 * a failed call never counts. If the D1 binding is missing or a stored row
 * cannot be read or parsed, the cap fails closed and no pull is made.
 *
 * A missing row on a readable store means $0 spent so far today.
 * Sandbox calls are free and skipped. Set the env var to "off", "0", or
 * "unlimited" to disable the cap.
 */
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";
import {
  dataforseoSpendStoreFromEnv,
  type DataforseoDailySpendStore,
} from "@/seo-uno/dataforseo-daily-spend-store";

export const DATAFORSEO_DAILY_CAP_USD_DEFAULT = 2;
export const DATAFORSEO_DAILY_CAP_ENV = "DATAFORSEO_DAILY_CAP_USD";
export const DATAFORSEO_DAILY_CAP_MESSAGE =
  "daily cap reached: DataForSEO calls are paused until the next UTC day";
export const DATAFORSEO_DAILY_CAP_UNAVAILABLE_MESSAGE =
  "DataForSEO calls are paused because the daily spend ledger is unavailable. No pull was made.";
/** Conservative live Lighthouse estimate (pricing.ts LIGHTHOUSE_LIVE_USD),
 *  used when the audit worker does not read the response envelope. */
export const DATAFORSEO_LIGHTHOUSE_LIVE_ESTIMATE_USD = 0.005;
/** Used when a caller does not pass a tighter per-endpoint estimate. */
export const DATAFORSEO_DEFAULT_RESERVE_USD = 0.1;

const OFF_VALUES = ["off", "false", "no", "unlimited", "0"];

export type DataforseoDailyCapDeps = {
  readEnv?: (name: string) => Promise<string | undefined>;
  store?: DataforseoDailySpendStore | null;
  now?: () => Date;
};

export type DataforseoSpendReservation =
  | { kind: "skipped" }
  | { kind: "reserved"; id: string; date: string; estimateUsd: number };

export function utcDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/**
 * Parse the cap. null means disabled. Unset, empty, or a non-numeric value
 * keeps the default ($2) so a typo cannot silently turn the guard off.
 */
export function parseDataforseoDailyCapUsd(
  value: string | undefined | null,
): number | null {
  if (value == null) return DATAFORSEO_DAILY_CAP_USD_DEFAULT;
  const trimmed = value.trim();
  if (trimmed === "") return DATAFORSEO_DAILY_CAP_USD_DEFAULT;
  if (OFF_VALUES.includes(trimmed.toLowerCase())) return null;
  const amount = Number(trimmed);
  if (!Number.isFinite(amount) || amount < 0) {
    return DATAFORSEO_DAILY_CAP_USD_DEFAULT;
  }
  return amount;
}

export function isDataforseoSandboxUrl(baseUrl?: string): boolean {
  return (baseUrl ?? "").includes("sandbox.dataforseo.com");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toUsd(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const amount = Number(value);
    if (Number.isFinite(amount) && amount >= 0) return amount;
  }
  return 0;
}

/** Sum task (or top-level) `cost` fields. Missing or invalid values are 0;
 *  this never invents a charge. */
export function costUsdFromDataforseoEnvelope(payload: unknown): number {
  if (!isRecord(payload)) return 0;
  let total = 0;
  if (Array.isArray(payload.tasks)) {
    for (const task of payload.tasks) {
      if (isRecord(task)) total += toUsd(task.cost);
    }
  }
  if (total > 0) return total;
  return toUsd(payload.cost);
}

let cachedStore: DataforseoDailySpendStore | null | undefined;

async function defaultStore(): Promise<DataforseoDailySpendStore | null> {
  if (cachedStore !== undefined) return cachedStore;
  cachedStore = await dataforseoSpendStoreFromEnv();
  return cachedStore;
}

export function resetDataforseoDailyCapStoreCacheForTests() {
  cachedStore = undefined;
}

async function resolveDeps(deps: DataforseoDailyCapDeps): Promise<{
  capUsd: number | null;
  store: DataforseoDailySpendStore | null;
  now: Date;
}> {
  const read = deps.readEnv ?? getOptionalEnvValue;
  const capUsd = parseDataforseoDailyCapUsd(
    await read(DATAFORSEO_DAILY_CAP_ENV),
  );
  const store = deps.store === undefined ? await defaultStore() : deps.store;
  const now = (deps.now ?? (() => new Date()))();
  return { capUsd, store, now };
}

function throwDailyCap(capUsd: number, spentUsd: number): never {
  throw new AppError(
    "DATAFORSEO_DAILY_CAP",
    `${DATAFORSEO_DAILY_CAP_MESSAGE} (spent $${spentUsd.toFixed(4)} of $${capUsd.toFixed(2)}).`,
  );
}

function throwUnavailable(cause?: string): never {
  const suffix = cause ? ` (${cause})` : "";
  throw new AppError(
    "DATAFORSEO_DAILY_CAP_UNAVAILABLE",
    `${DATAFORSEO_DAILY_CAP_UNAVAILABLE_MESSAGE}${suffix}`,
  );
}

async function readDayOrThrow(
  store: DataforseoDailySpendStore,
  date: string,
): Promise<Awaited<ReturnType<DataforseoDailySpendStore["getDay"]>>> {
  try {
    return await store.getDay(date);
  } catch (error) {
    const cause = error instanceof Error ? error.message : "unreadable";
    throwUnavailable(cause);
  }
}

/**
 * Reserve estimate USD on today's ledger, or throw if the call must not
 * proceed. Sandbox / disabled cap skip the ledger and return { kind: "skipped" }.
 */
export async function reserveLiveDataforseoSpend(
  estimateUsd: number,
  baseUrl?: string,
  deps: DataforseoDailyCapDeps = {},
): Promise<DataforseoSpendReservation> {
  if (isDataforseoSandboxUrl(baseUrl)) return { kind: "skipped" };
  const { capUsd, store, now } = await resolveDeps(deps);
  if (capUsd === null) return { kind: "skipped" };
  if (!store) throwUnavailable("spend ledger is not bound");
  const date = utcDateKey(now);
  const estimate = Math.max(0, estimateUsd);
  if (estimate === 0) {
    const day = await readDayOrThrow(store, date);
    const committed = (day?.spentUsd ?? 0) + (day?.reservedUsd ?? 0);
    if (committed >= capUsd) throwDailyCap(capUsd, committed);
    return { kind: "skipped" };
  }
  const id = crypto.randomUUID();
  let result: Awaited<ReturnType<DataforseoDailySpendStore["reserve"]>>;
  try {
    result = await store.reserve({
      date,
      estimateUsd: estimate,
      capUsd,
      id,
      now,
    });
  } catch (error) {
    const cause = error instanceof Error ? error.message : "reserve failed";
    throwUnavailable(cause);
  }
  if (!result.ok) {
    throwDailyCap(capUsd, result.spentUsd + result.reservedUsd);
  }
  return { kind: "reserved", id, date, estimateUsd: estimate };
}

export async function settleLiveDataforseoReservation(
  reservation: DataforseoSpendReservation,
  actualUsd: number,
  baseUrl?: string,
  deps: DataforseoDailyCapDeps = {},
): Promise<void> {
  if (reservation.kind !== "reserved") return;
  if (isDataforseoSandboxUrl(baseUrl)) return;
  const { capUsd, store, now } = await resolveDeps(deps);
  if (capUsd === null || !store) return;
  const actual = Number.isFinite(actualUsd) && actualUsd > 0 ? actualUsd : 0;
  try {
    await store.settle({
      date: reservation.date,
      id: reservation.id,
      estimateUsd: reservation.estimateUsd,
      actualUsd: actual,
      now,
    });
  } catch (error) {
    const cause = error instanceof Error ? error.message : "settle failed";
    throwUnavailable(cause);
  }
}

export async function rollbackLiveDataforseoReservation(
  reservation: DataforseoSpendReservation,
  baseUrl?: string,
  deps: DataforseoDailyCapDeps = {},
): Promise<void> {
  if (reservation.kind !== "reserved") return;
  if (isDataforseoSandboxUrl(baseUrl)) return;
  const { store, now } = await resolveDeps(deps);
  if (!store) return;
  try {
    await store.rollback({
      date: reservation.date,
      id: reservation.id,
      estimateUsd: reservation.estimateUsd,
      now,
    });
  } catch {
    // Rollback is best-effort so a failed call still surfaces the original error.
  }
}

export type DataforseoDailySpendView = {
  date: string;
  capUsd: number | null;
  spentUsd: number | null;
  requests: number | null;
  storeAvailable: boolean;
  asOf: string | null;
};

/** Read today's stored spend. Never calls DataForSEO. */
export async function readDataforseoDailySpend(
  deps: DataforseoDailyCapDeps = {},
): Promise<DataforseoDailySpendView> {
  const { capUsd, store, now } = await resolveDeps(deps);
  const date = utcDateKey(now);
  if (!store) {
    return {
      date,
      capUsd,
      spentUsd: null,
      requests: null,
      storeAvailable: false,
      asOf: null,
    };
  }
  try {
    const day = await store.getDay(date);
    if (!day) {
      return {
        date,
        capUsd,
        spentUsd: 0,
        requests: 0,
        storeAvailable: true,
        asOf: null,
      };
    }
    return {
      date,
      capUsd,
      spentUsd: day.spentUsd + day.reservedUsd,
      requests: day.requests,
      storeAvailable: true,
      asOf: day.updatedAt,
    };
  } catch {
    return {
      date,
      capUsd,
      spentUsd: null,
      requests: null,
      storeAvailable: false,
      asOf: null,
    };
  }
}
