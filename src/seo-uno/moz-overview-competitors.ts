/**
 * Async competitor fetch: start data.site.competitor.fetch, poll
 * async.call.lookup (free), then charge twice the competitors returned.
 * Failed or timed-out jobs never cache or increment the ledger.
 */
import {
  MOZ_ASYNC_POLL_MS,
  MOZ_ASYNC_TIMEOUT_MS,
  MOZ_COMPETITOR_RESERVE,
  MOZ_LOCALE,
  MOZ_METHOD_ASYNC_LOOKUP,
  MOZ_METHOD_COMPETITORS,
  MOZ_ROW_COST,
  mozCacheKey,
  mozJsonRpc,
  normalizeMozSiteQuery,
  cacheMonth,
  type MozRunnerDeps,
} from "@/seo-uno/moz";
import { readMozCachedEntry } from "@/seo-uno/moz-cache-month";
import type { MozPullOptions } from "@/seo-uno/moz-fetch";
import {
  parseCompetitors,
  type MozCompetitorList,
} from "@/seo-uno/moz-overview-parse";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function resultBody(payload: unknown): Record<string, unknown> {
  if (!isRecord(payload)) return {};
  const result = isRecord(payload.result) ? payload.result : payload;
  return isRecord(result) ? result : {};
}

export type MozAsyncCall = {
  id: string;
  status: string;
  result: unknown;
  error: unknown;
};

export type MozCompetitorPull = {
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  query: string;
  competitors?: MozCompetitorList;
  asyncId?: string;
  pending?: boolean;
};

export function parseAsyncCall(payload: unknown): MozAsyncCall | null {
  const body = resultBody(payload);
  const call = isRecord(body.async_call) ? body.async_call : null;
  if (!call || typeof call.id !== "string" || !call.id.trim()) return null;
  return {
    id: call.id,
    status: typeof call.status === "string" ? call.status : "pending",
    result: call.result ?? null,
    error: call.error ?? null,
  };
}

function asyncErrorMessage(error: unknown): string {
  if (isRecord(error) && typeof error.message === "string" && error.message) {
    return error.message.slice(0, 300);
  }
  return "Moz competitor job failed";
}

export async function lookupMozAsyncCall(
  token: string,
  asyncId: string,
  deps: MozRunnerDeps,
): Promise<MozAsyncCall> {
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_ASYNC_LOOKUP,
      params: { data: { id: asyncId } },
      rowsCharged: MOZ_ROW_COST.asyncLookup,
      cacheKey: null,
    },
    deps,
  );
  const call = parseAsyncCall(result.payload);
  if (!call) throw new Error("Moz async.call.lookup returned no async_call.");
  return call;
}

export async function startMozCompetitors(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<MozCompetitorPull> {
  const query = normalizeMozSiteQuery(siteQuery);
  const now = (deps.now ?? (() => new Date()))();
  const month = cacheMonth(now);
  if (!options?.force) {
    const cached = await readMozCachedEntry(
      deps.store,
      (readMonth) => mozCacheKey("competitors", query, readMonth),
      now,
    );
    if (cached) {
      return {
        fromCache: true,
        pulledAt: cached.pulledAt,
        rowsCharged: 0,
        query,
        competitors: parseCompetitors(cached.payload),
      };
    }
  }
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_COMPETITORS,
      params: {
        data: {
          target_query: { query, scope: "domain", locale: MOZ_LOCALE },
        },
      },
      rowsCharged: MOZ_COMPETITOR_RESERVE,
      cacheKey: null,
      force: true,
      actualRowsCharged: () => 0,
    },
    deps,
  );
  const call = parseAsyncCall(result.payload);
  if (!call) {
    throw new Error("Moz competitor.fetch did not return an async_call.");
  }
  if (call.status === "complete") {
    return finishCompetitorJob(query, month, call, deps, result.pulledAt);
  }
  await deps.store.set({
    key: mozCacheKey("competitors_job", query, month),
    month,
    pulledAt: result.pulledAt,
    rowsCharged: 0,
    payload: { asyncId: call.id },
  });
  return {
    fromCache: false,
    pulledAt: result.pulledAt,
    rowsCharged: 0,
    query,
    asyncId: call.id,
    pending: true,
  };
}

export async function finishCompetitorLookup(
  siteQuery: string,
  token: string,
  asyncId: string,
  deps: MozRunnerDeps,
): Promise<MozCompetitorPull> {
  const query = normalizeMozSiteQuery(siteQuery);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const call = await lookupMozAsyncCall(token, asyncId, deps);
  const pulledAt = (deps.now ?? (() => new Date()))().toISOString();
  if (call.status === "complete") {
    return finishCompetitorJob(query, month, call, deps, pulledAt);
  }
  return {
    fromCache: false,
    pulledAt,
    rowsCharged: 0,
    query,
    asyncId: call.id,
    pending: true,
  };
}

async function finishCompetitorJob(
  query: string,
  month: string,
  call: MozAsyncCall,
  deps: MozRunnerDeps,
  pulledAt: string,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  query: string;
  competitors: MozCompetitorList;
}> {
  if (call.error) {
    throw new Error(
      `Moz competitor job error: ${asyncErrorMessage(call.error)}`,
    );
  }
  const payload = { result: call.result };
  const competitors = parseCompetitors(payload);
  const rowsCharged = competitors.rows.length * 2;
  await deps.store.set({
    key: mozCacheKey("competitors", query, month),
    month,
    pulledAt,
    rowsCharged,
    payload,
  });
  return {
    fromCache: false,
    pulledAt,
    rowsCharged,
    query,
    competitors,
  };
}

export async function fetchMozCompetitors(
  siteQuery: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  competitors: MozCompetitorList;
  query: string;
}> {
  const started = await startMozCompetitors(siteQuery, token, deps, options);
  if (started.competitors) {
    return {
      fromCache: started.fromCache,
      pulledAt: started.pulledAt,
      rowsCharged: started.rowsCharged,
      competitors: started.competitors,
      query: started.query,
    };
  }
  if (!started.asyncId) {
    throw new Error("Moz competitor.fetch did not return a job id.");
  }
  const startedAt = (deps.now ?? (() => new Date()))().getTime();
  const sleep =
    deps.sleep ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  while (
    (deps.now ?? (() => new Date()))().getTime() - startedAt <
    MOZ_ASYNC_TIMEOUT_MS
  ) {
    await sleep(MOZ_ASYNC_POLL_MS);
    const looked = await finishCompetitorLookup(
      siteQuery,
      token,
      started.asyncId,
      deps,
    );
    if (looked.competitors) {
      return {
        fromCache: false,
        pulledAt: looked.pulledAt,
        rowsCharged: looked.rowsCharged,
        competitors: looked.competitors,
        query: looked.query,
      };
    }
  }
  throw new Error(
    "Moz competitor fetch timed out before a result arrived. No rows were added to the app ledger.",
  );
}
