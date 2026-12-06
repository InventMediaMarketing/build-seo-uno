import {
  mozLedgerAndQuotaLine,
  vendorQuotaFromPage,
} from "@/seo-uno/moz-display";
import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getMozDomainOverview,
  lookupMozCompetitorJob,
  pullMozOverviewSection,
} from "@/serverFunctions/seoUnoMozOverview";
import { MOZ_ASYNC_POLL_MS } from "@/seo-uno/moz";
import type { CachedView } from "@/seo-uno/moz-hub-widgets";
import {
  CompetitorsPanel,
  RankingPanel,
  TopPagesPanel,
} from "@/seo-uno/moz-overview-panels";
import { IntersectPanel } from "@/seo-uno/moz-overview-more";
import {
  applyOverviewResult,
  type OverviewErrors,
  type OverviewLedger,
  type OverviewSection,
} from "@/seo-uno/moz-overview-apply";
import {
  intersectReservedRows,
  rankingReservedRows,
  type MozCompetitorList,
  type MozIntersectList,
  type MozRankingCount,
  type MozRankingKeywordList,
  type MozTopPageList,
} from "@/seo-uno/moz-overview-parse";

export function MozDomainOverviewSection({ projectId }: { projectId: string }) {
  const page = useQuery({
    queryKey: ["seo-uno", "moz", "domain-overview", projectId],
    queryFn: () => getMozDomainOverview({ data: { projectId } }),
  });
  const [topPages, setTopPages] = useState<CachedView<{
    topPages: MozTopPageList;
  }> | null>(null);
  const [rankingCount, setRankingCount] = useState<CachedView<{
    count: MozRankingCount;
  }> | null>(null);
  const [rankingList, setRankingList] = useState<CachedView<{
    keywords: MozRankingKeywordList;
  }> | null>(null);
  const [competitors, setCompetitors] = useState<CachedView<{
    competitors: MozCompetitorList;
  }> | null>(null);
  const [intersect, setIntersect] = useState<CachedView<{
    intersect: MozIntersectList;
  }> | null>(null);
  const [errors, setErrors] = useState<OverviewErrors>({});
  const [ledger, setLedger] = useState<OverviewLedger | null>(null);
  const [pendingSection, setPendingSection] = useState<OverviewSection | null>(
    null,
  );
  const [competitorJobId, setCompetitorJobId] = useState<string | null>(null);

  const pull = useMutation({
    mutationFn: (input: { section: OverviewSection; force: boolean }) =>
      pullMozOverviewSection({
        data: {
          projectId,
          section: input.section,
          force: input.force,
        },
      }),
    onSuccess: applyPullResult,
    onSettled: () => setPendingSection(null),
  });
  const lookup = useMutation({
    mutationFn: (asyncId: string) =>
      lookupMozCompetitorJob({ data: { projectId, asyncId } }),
    onSuccess: applyPullResult,
  });

  function applyPullResult(result: Parameters<typeof applyOverviewResult>[0]) {
    applyOverviewResult(result, {
      setErrors,
      setLedger,
      setTopPages,
      setRankingCount,
      setRankingList,
      setCompetitors,
      setIntersect,
      setCompetitorJobId,
    });
  }

  useEffect(() => {
    if (!competitorJobId) return;
    const timer = setInterval(() => {
      lookup.mutate(competitorJobId);
    }, MOZ_ASYNC_POLL_MS);
    return () => clearInterval(timer);
  }, [competitorJobId, lookup]);

  const data = page.data;
  const topView = topPages ?? data?.cached.topPages ?? null;
  const countView = rankingCount ?? data?.cached.rankingCount ?? null;
  const listView = rankingList ?? data?.cached.rankingList ?? null;
  const competitorView = competitors ?? data?.cached.competitors ?? null;
  const intersectView = intersect ?? data?.cached.intersect ?? null;
  const rowsUsed = ledger?.rowsUsed ?? data?.rowsUsed ?? 0;
  const rowsLeft = ledger?.rowsLeft ?? data?.rowsLeft ?? 0;
  const cap = ledger?.monthlyRowCap ?? data?.monthlyRowCap ?? 0;
  const connected = data?.connected === true;
  const rankingRows = rankingReservedRows(
    Boolean(countView),
    Boolean(listView),
  );
  const competitorCount = competitorView?.competitors.rows.length ?? 0;
  const intersectRows = intersectReservedRows(competitorCount) || 30;

  function requestPull(section: OverviewSection, force: boolean) {
    setPendingSection(section);
    pull.mutate({ section, force });
  }

  return (
    <div className="mx-auto mb-6 flex w-full max-w-6xl flex-col gap-4">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-medium">Moz domain overview</h2>
        <p className="text-sm opacity-70">
          Nothing auto-pulls on this page. Each Moz section has its own
          cost-labeled button and spends rows only when you click Pull or
          Refresh. Reopening a cached section costs 0 rows.
        </p>
        {data?.query ? (
          <p className="text-sm">Target: {data.query}</p>
        ) : (
          <p className="text-sm opacity-70">
            This project has no domain, so Moz lists cannot be pulled.
          </p>
        )}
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
      </header>
      {page.isLoading ? (
        <p className="text-sm">Checking Moz domain overview cache…</p>
      ) : (
        <>
          <TopPagesPanel
            view={topView}
            connected={connected}
            pending={pendingSection === "top_pages"}
            error={errors.top_pages}
            onPull={() => requestPull("top_pages", false)}
            onRefresh={() => requestPull("top_pages", true)}
          />
          <RankingPanel
            count={countView}
            keywords={listView}
            connected={connected}
            pending={pendingSection === "ranking"}
            error={errors.ranking}
            countError={errors.count}
            listError={errors.list}
            reservedRows={rankingRows}
            onPull={() => requestPull("ranking", false)}
            onRefresh={() => requestPull("ranking", true)}
          />
          <CompetitorsPanel
            view={competitorView}
            connected={connected}
            pending={pendingSection === "competitors"}
            waiting={Boolean(competitorJobId)}
            error={errors.competitors}
            onPull={() => requestPull("competitors", false)}
            onRefresh={() => requestPull("competitors", true)}
          />
          <IntersectPanel
            view={intersectView}
            connected={connected}
            pending={pendingSection === "intersect"}
            hasCompetitors={competitorCount > 0}
            reservedRows={intersectRows}
            error={errors.intersect}
            onPull={() => requestPull("intersect", false)}
            onRefresh={() => requestPull("intersect", true)}
          />
        </>
      )}
    </div>
  );
}
