/**
 * Keyword Planner feed service: the single entry point used by the dashboard
 * server functions, REST (/api/v1/feeds/keyword-planner/*) and MCP tools, so
 * all three show the same data and the same not-connected state.
 *
 * Order of operations for every call:
 *  1. read env (names only), evaluate the connected gate (config.ts),
 *  2. not connected -> return a not-connected result, NO network call,
 *  3. look in the 30-day cache,
 *  4. otherwise call Google (client.ts, 1 QPS per customer) and cache it.
 */
import {
  KEYWORD_PLANNER_CACHE_TTL_MS,
  KEYWORD_PLANNER_FEED_ID,
  KEYWORD_PLANNER_PROVIDER,
  KEYWORD_PLANNER_VOLUME_NOTE,
  evaluateKeywordPlannerStatus,
  readKeywordPlannerEnv,
  type KeywordPlannerEnv,
  type KeywordPlannerStatus,
} from "./config";
import {
  IDEAS_SOURCE,
  METRICS_SOURCE,
  KeywordPlannerApiError,
  cleanKeywords,
  generateKeywordHistoricalMetrics,
  generateKeywordIdeas,
  type IdeasSeed,
  type KeywordPlannerDeps,
  type KeywordPlannerRow,
  type KeywordTargeting,
} from "./client";
import { z } from "zod";
import type { FeedNotConnected } from "../types";

export type FeedCache = {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
};

export type KeywordPlannerServiceDeps = KeywordPlannerDeps & {
  readEnv: (name: string) => Promise<string | undefined>;
  cache?: FeedCache | null;
};

export type KeywordPlannerConnected = {
  feed: typeof KEYWORD_PLANNER_FEED_ID;
  connected: true;
  provider: typeof KEYWORD_PLANNER_PROVIDER;
  source: string;
  /** When the data was pulled from Google (original time when cached). */
  pulled_at: string;
  cached: boolean;
  volume_note: string;
  rows: KeywordPlannerRow[];
  next_page_token: string | null;
  total_size: number | null;
};

export type KeywordPlannerResult = FeedNotConnected | KeywordPlannerConnected;

function notConnected(
  status: KeywordPlannerStatus,
  source: string,
): FeedNotConnected {
  return {
    feed: KEYWORD_PLANNER_FEED_ID,
    connected: false,
    reason: status.reason ?? "not connected",
    reason_code: status.reason_code ?? "not_connected",
    reasons: status.reasons,
    provider: KEYWORD_PLANNER_PROVIDER,
    source,
    pulled_at: null,
    rows: [],
  };
}

async function loadGate(deps: KeywordPlannerServiceDeps): Promise<{
  env: KeywordPlannerEnv;
  status: KeywordPlannerStatus;
}> {
  const env = await readKeywordPlannerEnv(deps.readEnv);
  return { env, status: evaluateKeywordPlannerStatus(env) };
}

export async function getKeywordPlannerStatus(
  deps: Pick<KeywordPlannerServiceDeps, "readEnv">,
): Promise<KeywordPlannerStatus> {
  return (await loadGate(deps)).status;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

// Validated shape of a cache entry (the connected result is trusted only if
// it looks like one; anything else is treated as a miss and deleted).
const cachedEntrySchema = z.object({
  stored_at: z.string(),
  result: z.custom<KeywordPlannerConnected>(
    (value) =>
      typeof value === "object" &&
      value !== null &&
      "connected" in value &&
      value.connected === true &&
      "rows" in value &&
      Array.isArray(value.rows),
  ),
});
type CachedEntry = z.infer<typeof cachedEntrySchema>;

async function readCache(
  deps: KeywordPlannerServiceDeps,
  key: string,
): Promise<KeywordPlannerConnected | null> {
  if (!deps.cache) return null;
  const raw = await deps.cache.get(key);
  if (!raw) return null;
  try {
    const entry = cachedEntrySchema.parse(JSON.parse(raw));
    const age =
      (deps.now ?? (() => new Date()))().getTime() -
      new Date(entry.stored_at).getTime();
    if (
      !Number.isFinite(age) ||
      age < 0 ||
      age >= KEYWORD_PLANNER_CACHE_TTL_MS
    ) {
      await deps.cache.delete(key);
      return null;
    }
    // Keep the original pulled_at: a cached row is never re-stamped as fresh.
    return { ...entry.result, cached: true };
  } catch {
    await deps.cache.delete(key);
    return null;
  }
}

async function writeCache(
  deps: KeywordPlannerServiceDeps,
  key: string,
  result: KeywordPlannerConnected,
) {
  if (!deps.cache) return;
  const entry: CachedEntry = {
    stored_at: (deps.now ?? (() => new Date()))().toISOString(),
    result,
  };
  await deps.cache.put(key, JSON.stringify(entry));
}

function invalid(message: string): KeywordPlannerApiError {
  return new KeywordPlannerApiError({
    code: "invalid_request",
    httpStatus: 400,
    message,
  });
}

export type KeywordIdeasInput = {
  seed: IdeasSeed;
  targeting?: KeywordTargeting;
  pageSize?: number;
  pageToken?: string | null;
  maxPages?: number;
};

export async function getKeywordIdeas(
  input: KeywordIdeasInput,
  deps: KeywordPlannerServiceDeps,
): Promise<KeywordPlannerResult> {
  const { env, status } = await loadGate(deps);
  if (!status.connected) return notConnected(status, IDEAS_SOURCE);
  const seed = input.seed;
  if (
    "keywords" in seed &&
    cleanKeywords(seed.keywords, 20).length === 0 &&
    !("url" in seed)
  ) {
    throw invalid("Provide 1 to 20 seed keywords, a url, or a site.");
  }
  const cacheKey = `ideas/${await sha256Hex(
    JSON.stringify({
      customer: env.customerId,
      seed:
        "keywords" in seed
          ? { ...seed, keywords: cleanKeywords(seed.keywords, 20) }
          : seed,
      targeting: input.targeting ?? null,
      pageSize: input.pageSize ?? null,
      pageToken: input.pageToken ?? null,
      maxPages: input.maxPages ?? 1,
    }),
  )}`;
  const hit = await readCache(deps, cacheKey);
  if (hit) return hit;
  const page = await generateKeywordIdeas(env, input, deps);
  const result: KeywordPlannerConnected = {
    feed: KEYWORD_PLANNER_FEED_ID,
    connected: true,
    provider: KEYWORD_PLANNER_PROVIDER,
    source: IDEAS_SOURCE,
    pulled_at: page.pulled_at,
    cached: false,
    volume_note: KEYWORD_PLANNER_VOLUME_NOTE,
    rows: page.rows,
    next_page_token: page.next_page_token,
    total_size: page.total_size,
  };
  await writeCache(deps, cacheKey, result);
  return result;
}

export type KeywordMetricsInput = {
  keywords: readonly string[];
  targeting?: KeywordTargeting;
  includeAverageCpc?: boolean;
};

export async function getKeywordMetrics(
  input: KeywordMetricsInput,
  deps: KeywordPlannerServiceDeps,
): Promise<KeywordPlannerResult> {
  const { env, status } = await loadGate(deps);
  if (!status.connected) return notConnected(status, METRICS_SOURCE);
  const keywords = cleanKeywords(input.keywords, Number.MAX_SAFE_INTEGER);
  if (keywords.length === 0) throw invalid("Provide at least one keyword.");
  const cacheKey = `metrics/${await sha256Hex(
    JSON.stringify({
      customer: env.customerId,
      keywords,
      targeting: input.targeting ?? null,
      cpc: Boolean(input.includeAverageCpc),
    }),
  )}`;
  const hit = await readCache(deps, cacheKey);
  if (hit) return hit;
  const out = await generateKeywordHistoricalMetrics(
    env,
    { ...input, keywords },
    deps,
  );
  const result: KeywordPlannerConnected = {
    feed: KEYWORD_PLANNER_FEED_ID,
    connected: true,
    provider: KEYWORD_PLANNER_PROVIDER,
    source: METRICS_SOURCE,
    pulled_at: out.pulled_at,
    cached: false,
    volume_note: KEYWORD_PLANNER_VOLUME_NOTE,
    rows: out.rows,
    next_page_token: null,
    total_size: out.rows.length,
  };
  await writeCache(deps, cacheKey, result);
  return result;
}
