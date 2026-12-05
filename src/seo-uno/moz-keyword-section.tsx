import {
  mozLedgerAndQuotaLine,
  vendorQuotaFromPage,
} from "@/seo-uno/moz-display";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getMozKeywordResearch,
  lookupMozSuggestionJob,
  pullMozKeywordSection,
} from "@/serverFunctions/seoUnoMozKeyword";
import { MOZ_ASYNC_POLL_MS, MOZ_LOCALE } from "@/seo-uno/moz";
import {
  normalizeMozKeyword,
  MOZ_KEYWORD_DEVICE,
  MOZ_KEYWORD_ENGINE,
} from "@/seo-uno/moz-keyword-query";
import type { CachedView } from "@/seo-uno/moz-hub-widgets";
import {
  KeywordMetricsPanel,
  KeywordSerpPanel,
  KeywordSuggestionsPanel,
} from "@/seo-uno/moz-keyword-panels";
import type {
  MozKeywordMetrics,
  MozSerpView,
  MozSuggestionList,
} from "@/seo-uno/moz-keyword-parse";

type KeywordSection = "metrics" | "suggestions" | "serp";

type Ledger = {
  rowsUsed: number;
  rowsLeft: number;
  monthlyRowCap: number;
};

type KeywordErrors = Partial<Record<KeywordSection, string>>;

type PullResult = {
  ok?: boolean;
  section?: KeywordSection;
  rowsUsed?: number;
  rowsLeft?: number;
  monthlyRowCap?: number;
  metrics?: CachedView<{ metrics: MozKeywordMetrics }>;
  suggestions?: CachedView<{ suggestions: MozSuggestionList }>;
  serp?: CachedView<{ serp: MozSerpView }>;
  asyncId?: string;
  pending?: boolean;
  reason?: string;
};

export function MozKeywordResearchSection({
  projectId,
  keywordInput,
}: {
  projectId: string;
  keywordInput: string;
}) {
  const [keyword, setKeyword] = useState(keywordInput);
  const trimmed = keyword.trim();
  const keywordKey = normalizeMozKeyword(trimmed);
  const page = useQuery({
    queryKey: ["seo-uno", "moz", "keyword-research", projectId, keywordKey],
    queryFn: () =>
      getMozKeywordResearch({
        data: { projectId, keyword: trimmed },
      }),
  });
  const [metrics, setMetrics] = useState<CachedView<{
    metrics: MozKeywordMetrics;
  }> | null>(null);
  const [suggestions, setSuggestions] = useState<CachedView<{
    suggestions: MozSuggestionList;
  }> | null>(null);
  const [serp, setSerp] = useState<CachedView<{
    serp: MozSerpView;
  }> | null>(null);
  const [errors, setErrors] = useState<KeywordErrors>({});
  const [ledger, setLedger] = useState<Ledger | null>(null);
  const [pendingSection, setPendingSection] = useState<KeywordSection | null>(
    null,
  );
  const [suggestionJobId, setSuggestionJobId] = useState<string | null>(null);

  useEffect(() => {
    setKeyword(keywordInput);
  }, [keywordInput]);

  useEffect(() => {
    setMetrics(null);
    setSuggestions(null);
    setSerp(null);
    setErrors({});
    setSuggestionJobId(null);
  }, [keywordKey]);

  const pull = useMutation({
    mutationFn: (input: { section: KeywordSection; force: boolean }) =>
      pullMozKeywordSection({
        data: {
          projectId,
          keyword: trimmed,
          section: input.section,
          force: input.force,
        },
      }),
    onSuccess: applyPullResult,
    onSettled: () => setPendingSection(null),
  });
  const lookup = useMutation({
    mutationFn: (asyncId: string) =>
      lookupMozSuggestionJob({
        data: { projectId, keyword: trimmed, asyncId },
      }),
    onSuccess: applyPullResult,
  });

  function applyPullResult(result: PullResult) {
    if (
      typeof result.rowsUsed === "number" &&
      typeof result.rowsLeft === "number" &&
      typeof result.monthlyRowCap === "number"
    ) {
      setLedger({
        rowsUsed: result.rowsUsed,
        rowsLeft: result.rowsLeft,
        monthlyRowCap: result.monthlyRowCap,
      });
    }
    if (result.metrics) setMetrics(result.metrics);
    if (result.suggestions) {
      setSuggestions(result.suggestions);
      setSuggestionJobId(null);
    }
    if (result.serp) setSerp(result.serp);
    if (result.pending && result.asyncId) {
      setSuggestionJobId(result.asyncId);
    }
    const section = result.section;
    if (section) {
      setErrors((current) => ({
        ...current,
        [section]: result.ok === false ? result.reason : undefined,
      }));
    }
  }

  useEffect(() => {
    if (!suggestionJobId) return;
    const timer = setInterval(() => {
      lookup.mutate(suggestionJobId);
    }, MOZ_ASYNC_POLL_MS);
    return () => clearInterval(timer);
  }, [suggestionJobId, lookup]);

  const data = page.data;
  const metricsView = metrics ?? data?.cached.metrics ?? null;
  const suggestionView = suggestions ?? data?.cached.suggestions ?? null;
  const serpView = serp ?? data?.cached.serp ?? null;
  const rowsUsed = ledger?.rowsUsed ?? data?.rowsUsed ?? 0;
  const rowsLeft = ledger?.rowsLeft ?? data?.rowsLeft ?? 0;
  const cap = ledger?.monthlyRowCap ?? data?.monthlyRowCap ?? 0;
  const connected = data?.connected === true;
  const canPull = connected && trimmed.length > 0;

  function requestPull(section: KeywordSection, force: boolean) {
    if (!canPull) return;
    setPendingSection(section);
    setErrors((current) => ({ ...current, [section]: undefined }));
    if (section === "suggestions") setSuggestionJobId(null);
    pull.mutate({ section, force });
  }

  return (
    <div className="flex w-full flex-col gap-[length:var(--o-gap)]">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-medium">Moz keyword research</h2>
        <p className="text-sm opacity-70">
          Nothing auto-pulls on this page. Each Moz section has its own
          cost-labeled button and spends rows only when you click Pull or
          Refresh. Reopening a cached section costs 0 rows.
        </p>
        <label className="flex flex-col gap-1 text-sm">
          Keyword
          <input
            className="o-input"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="thankful vibe"
          />
        </label>
        <p className="text-sm opacity-70">
          Locale {MOZ_LOCALE}, {MOZ_KEYWORD_ENGINE} {MOZ_KEYWORD_DEVICE}.
        </p>
        <p className="text-sm opacity-70">
          {mozLedgerAndQuotaLine({
            rowsUsed,
            monthlyRowCap: cap,
            rowsLeft,
            ...vendorQuotaFromPage(data),
          })}
        </p>
        {data && !connected ? (
          <p className="text-sm opacity-70">{data.reason}</p>
        ) : null}
        {!trimmed ? (
          <p className="text-sm opacity-70">
            Enter a keyword to pull Moz data.
          </p>
        ) : null}
      </header>
      {page.isLoading ? (
        <p className="text-sm">Checking Moz keyword research cache…</p>
      ) : (
        <>
          <KeywordMetricsPanel
            view={metricsView}
            connected={canPull}
            pending={pendingSection === "metrics"}
            error={errors.metrics}
            onPull={() => requestPull("metrics", false)}
            onRefresh={() => requestPull("metrics", true)}
          />
          <KeywordSuggestionsPanel
            view={suggestionView}
            connected={canPull}
            pending={
              pendingSection === "suggestions" || Boolean(suggestionJobId)
            }
            error={errors.suggestions}
            onPull={() => requestPull("suggestions", false)}
            onRefresh={() => requestPull("suggestions", true)}
          />
          <KeywordSerpPanel
            view={serpView}
            connected={canPull}
            pending={pendingSection === "serp"}
            projectDomain={data?.projectDomain ?? null}
            error={errors.serp}
            onPull={() => requestPull("serp", false)}
            onRefresh={() => requestPull("serp", true)}
          />
        </>
      )}
    </div>
  );
}
