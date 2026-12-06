/**
 * Async keyword suggestions: start data.keyword.suggestion.list, poll
 * async.call.lookup (free), then charge one row per returned suggestion.
 * Failed or timed-out jobs never cache or increment the ledger.
 * A completed NotFoundError is an empty list at 0 rows.
 */
import {
  MOZ_ASYNC_POLL_MS,
  MOZ_LIST_LIMIT,
  MOZ_METHOD_KEYWORD_SUGGEST,
  MOZ_ROW_COST,
  MOZ_SUGGEST_TIMEOUT_MS,
  mozCacheKey,
  mozJsonRpc,
  cacheMonth,
  type MozRunnerDeps,
} from "@/seo-uno/moz";
import { readMozCachedEntry } from "@/seo-uno/moz-cache-month";
import {
  mozKeywordTarget,
  mozKeywordSerpQuery,
} from "@/seo-uno/moz-keyword-query";
import type { MozPullOptions } from "@/seo-uno/moz-fetch";
import {
  lookupMozAsyncCall,
  parseAsyncCall,
  type MozAsyncCall,
} from "@/seo-uno/moz-overview-competitors";
import {
  isSuggestionNotFound,
  parseKeywordSuggestions,
  suggestionRowsCharged,
  type MozSuggestionList,
} from "@/seo-uno/moz-keyword-parse";

export type MozSuggestionPull = {
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  query: string;
  suggestions?: MozSuggestionList;
  asyncId?: string;
  pending?: boolean;
};

export async function startMozSuggestions(
  keyword: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<MozSuggestionPull> {
  const query = mozKeywordTarget(keyword);
  const now = (deps.now ?? (() => new Date()))();
  const month = cacheMonth(now);
  if (!options?.force) {
    const cached = await readMozCachedEntry(
      deps.store,
      (readMonth) => mozCacheKey("kw_suggest", query, readMonth),
      now,
    );
    if (cached) {
      return {
        fromCache: true,
        pulledAt: cached.pulledAt,
        rowsCharged: 0,
        query,
        suggestions: parseKeywordSuggestions(cached.payload),
      };
    }
  }
  const result = await mozJsonRpc(
    {
      token,
      method: MOZ_METHOD_KEYWORD_SUGGEST,
      params: {
        data: {
          serp_query: mozKeywordSerpQuery(keyword),
          options: { strategy: "default" },
          page: { n: 0, limit: MOZ_LIST_LIMIT },
        },
      },
      rowsCharged: MOZ_ROW_COST.kwSuggest,
      cacheKey: null,
      force: true,
      actualRowsCharged: () => 0,
    },
    deps,
  );
  const call = parseAsyncCall(result.payload);
  if (!call) {
    throw new Error("Moz suggestion.list did not return an async_call.");
  }
  if (call.status === "complete") {
    return finishSuggestionJob(query, month, call, deps, result.pulledAt);
  }
  await deps.store.set({
    key: mozCacheKey("kw_suggest_job", query, month),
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

export async function finishSuggestionLookup(
  keyword: string,
  token: string,
  asyncId: string,
  deps: MozRunnerDeps,
): Promise<MozSuggestionPull> {
  const query = mozKeywordTarget(keyword);
  const month = cacheMonth((deps.now ?? (() => new Date()))());
  const call = await lookupMozAsyncCall(token, asyncId, deps);
  const pulledAt = (deps.now ?? (() => new Date()))().toISOString();
  if (call.status === "complete") {
    return finishSuggestionJob(query, month, call, deps, pulledAt);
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

async function finishSuggestionJob(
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
  suggestions: MozSuggestionList;
}> {
  if (call.error && !isSuggestionNotFound(call.error)) {
    throw new Error(
      `Moz suggestion job error: ${suggestionErrorMessage(call.error)}`,
    );
  }
  const payload =
    call.error && isSuggestionNotFound(call.error)
      ? { result: { suggestions: [] } }
      : { result: call.result };
  const suggestions = parseKeywordSuggestions(payload);
  const rowsCharged = suggestionRowsCharged(payload, MOZ_LIST_LIMIT);
  await deps.store.set({
    key: mozCacheKey("kw_suggest", query, month),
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
    suggestions,
  };
}

function suggestionErrorMessage(error: unknown): string {
  if (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    typeof error.message === "string" &&
    error.message
  ) {
    return error.message.slice(0, 300);
  }
  return "Moz suggestion job failed";
}

export async function fetchMozKeywordSuggestions(
  keyword: string,
  token: string,
  deps: MozRunnerDeps,
  options?: MozPullOptions,
): Promise<{
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
  suggestions: MozSuggestionList;
  query: string;
}> {
  const started = await startMozSuggestions(keyword, token, deps, options);
  if (started.suggestions) {
    return {
      fromCache: started.fromCache,
      pulledAt: started.pulledAt,
      rowsCharged: started.rowsCharged,
      suggestions: started.suggestions,
      query: started.query,
    };
  }
  if (!started.asyncId) {
    throw new Error("Moz suggestion.list did not return a job id.");
  }
  const startedAt = (deps.now ?? (() => new Date()))().getTime();
  const sleep =
    deps.sleep ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  while (
    (deps.now ?? (() => new Date()))().getTime() - startedAt <
    MOZ_SUGGEST_TIMEOUT_MS
  ) {
    await sleep(MOZ_ASYNC_POLL_MS);
    const looked = await finishSuggestionLookup(
      keyword,
      token,
      started.asyncId,
      deps,
    );
    if (looked.suggestions) {
      return {
        fromCache: false,
        pulledAt: looked.pulledAt,
        rowsCharged: looked.rowsCharged,
        suggestions: looked.suggestions,
        query: looked.query,
      };
    }
  }
  throw new Error(
    "Moz suggestion fetch timed out before a result arrived. No rows were added to the app ledger.",
  );
}
