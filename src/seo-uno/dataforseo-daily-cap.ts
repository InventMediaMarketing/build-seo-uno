/**
 * seo.uno fork: a default-on daily DataForSEO spend cap for self-host.
 *
 * Upstream Seo Uno meters DataForSEO only in hosted mode (Autumn credits).
 * In cloudflare_access / self-host, meterDataforseoCalls runs the provider
 * call with no cap, so a $50 deposit could be spent in one session. This
 * module refuses a live call once spend for the current UTC day reaches
 * DATAFORSEO_DAILY_CAP_USD (default $2). Sandbox calls are free and skipped.
 *
 * The counter lives in the shared KV binding (app + audit workers use the
 * same namespace). Set the var to "off", "0", or "unlimited" to disable.
 *
 * DataForSEO itself also lets the account owner set a daily expenses limit
 * in the dashboard (Settings); over-limit tasks return error 40203. That is
 * a second, provider-side guard — see docs/seo-uno/DATAFORSEO.md.
 */
import { AppError } from "@/server/lib/errors";
import { getOptionalEnvValue } from "@/server/lib/runtime-env";

export const DATAFORSEO_DAILY_CAP_USD_DEFAULT = 2;
export const DATAFORSEO_DAILY_CAP_ENV = "DATAFORSEO_DAILY_CAP_USD";
export const DATAFORSEO_DAILY_CAP_MESSAGE =
  "daily cap reached: DataForSEO calls are paused until the next UTC day";
/** Conservative live Lighthouse estimate (pricing.ts LIGHTHOUSE_LIVE_USD),
 *  used only when the audit worker does not read the response envelope. */
export const DATAFORSEO_LIGHTHOUSE_LIVE_ESTIMATE_USD = 0.005;

const KV_PREFIX = "seo-uno/dataforseo-daily-cap/";
const OFF_VALUES = ["off", "false", "no", "unlimited", "0"];

export type DataforseoDailyCapStore = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
};

export type DataforseoDailyCapDeps = {
  readEnv?: (name: string) => Promise<string | undefined>;
  store?: DataforseoDailyCapStore | null;
  now?: () => Date;
};

type DayEntry = {
  date: string;
  spentUsd: number;
  requests: number;
};

export function utcDateKey(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function capKvKey(date: string): string {
  return `${KV_PREFIX}${date}`;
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

function emptyEntry(date: string): DayEntry {
  return { date, spentUsd: 0, requests: 0 };
}

function parseEntry(raw: string | null, date: string): DayEntry {
  if (!raw) return emptyEntry(date);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || parsed.date !== date) return emptyEntry(date);
    return {
      date,
      spentUsd: toUsd(parsed.spentUsd),
      requests: Math.max(0, Math.floor(toUsd(parsed.requests))),
    };
  } catch {
    return emptyEntry(date);
  }
}

let cachedStore: DataforseoDailyCapStore | null | undefined;
let missingStoreWarned = false;

async function defaultStore(): Promise<DataforseoDailyCapStore | null> {
  if (cachedStore !== undefined) return cachedStore;
  try {
    const { env } = await import("cloudflare:workers");
    const kv = (env as { KV?: DataforseoDailyCapStore }).KV;
    if (!kv || typeof kv.get !== "function" || typeof kv.put !== "function") {
      cachedStore = null;
      return null;
    }
    const store: DataforseoDailyCapStore = {
      get: (key) => kv.get(key),
      put: async (key, value) => {
        // 3-day TTL so a missed rotation cannot leave a counter forever.
        await (
          kv as DataforseoDailyCapStore & {
            put(
              key: string,
              value: string,
              options?: { expirationTtl: number },
            ): Promise<void>;
          }
        ).put(key, value, { expirationTtl: 3 * 24 * 60 * 60 });
      },
    };
    cachedStore = store;
    return store;
  } catch {
    cachedStore = null;
    return null;
  }
}

export function resetDataforseoDailyCapStoreCacheForTests() {
  cachedStore = undefined;
  missingStoreWarned = false;
}

async function resolveDeps(deps: DataforseoDailyCapDeps): Promise<{
  capUsd: number | null;
  store: DataforseoDailyCapStore | null;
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

/**
 * Call before a live DataForSEO request. No-ops for the sandbox host, when
 * the cap is disabled, or when no KV store is bound (cannot enforce; a
 * one-time warning is logged).
 */
export async function assertLiveDataforseoDailyCap(
  baseUrl?: string,
  deps: DataforseoDailyCapDeps = {},
): Promise<void> {
  if (isDataforseoSandboxUrl(baseUrl)) return;
  const { capUsd, store, now } = await resolveDeps(deps);
  if (capUsd === null) return;
  if (!store) {
    if (!missingStoreWarned) {
      missingStoreWarned = true;
      console.warn(
        "[seo.uno] DATAFORSEO_DAILY_CAP_USD is on, but no KV binding is available to enforce it",
      );
    }
    return;
  }
  const date = utcDateKey(now);
  const entry = parseEntry(await store.get(capKvKey(date)), date);
  if (entry.spentUsd >= capUsd) throwDailyCap(capUsd, entry.spentUsd);
}

/** Add a provider-reported (or conservative estimate) USD amount to today's total. */
export async function recordLiveDataforseoSpend(
  payload: unknown,
  baseUrl?: string,
  deps: DataforseoDailyCapDeps = {},
): Promise<void> {
  if (isDataforseoSandboxUrl(baseUrl)) return;
  const costUsd = costUsdFromDataforseoEnvelope(payload);
  if (costUsd <= 0) return;
  const { capUsd, store, now } = await resolveDeps(deps);
  if (capUsd === null || !store) return;
  const date = utcDateKey(now);
  const key = capKvKey(date);
  const entry = parseEntry(await store.get(key), date);
  entry.spentUsd += costUsd;
  entry.requests += 1;
  await store.put(key, JSON.stringify(entry));
}

export type DataforseoDailySpendView = {
  date: string;
  capUsd: number | null;
  spentUsd: number | null;
  requests: number | null;
  storeAvailable: boolean;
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
    };
  }
  const raw = await store.get(capKvKey(date));
  if (!raw) {
    return {
      date,
      capUsd,
      spentUsd: 0,
      requests: 0,
      storeAvailable: true,
    };
  }
  const entry = parseEntry(raw, date);
  return {
    date,
    capUsd,
    spentUsd: entry.spentUsd,
    requests: entry.requests,
    storeAvailable: true,
  };
}
