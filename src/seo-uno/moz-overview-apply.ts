import type {
  lookupMozCompetitorJob,
  pullMozOverviewSection,
} from "@/serverFunctions/seoUnoMozOverview";
import type { CachedView } from "@/seo-uno/moz-hub-widgets";
import type {
  MozCompetitorList,
  MozIntersectList,
  MozRankingCount,
  MozRankingKeywordList,
  MozTopPageList,
} from "@/seo-uno/moz-overview-parse";

export type OverviewSection =
  | "top_pages"
  | "ranking"
  | "competitors"
  | "intersect";

export type OverviewErrors = Partial<Record<OverviewSection, string>> & {
  count?: string;
  list?: string;
};

export type OverviewLedger = {
  rowsUsed: number;
  rowsLeft: number;
  monthlyRowCap: number;
};

type OverviewResult =
  | Awaited<ReturnType<typeof pullMozOverviewSection>>
  | Awaited<ReturnType<typeof lookupMozCompetitorJob>>;

export function applyOverviewLedger(
  result: { rowsUsed?: number; rowsLeft?: number; monthlyRowCap: number },
  setLedger: (ledger: OverviewLedger) => void,
) {
  if (
    typeof result.rowsUsed === "number" &&
    typeof result.rowsLeft === "number"
  ) {
    setLedger({
      rowsUsed: result.rowsUsed,
      rowsLeft: result.rowsLeft,
      monthlyRowCap: result.monthlyRowCap,
    });
  }
}

export function applyOverviewResult(
  result: OverviewResult,
  setters: {
    setErrors: (update: (prev: OverviewErrors) => OverviewErrors) => void;
    setLedger: (ledger: OverviewLedger) => void;
    setTopPages: (view: CachedView<{ topPages: MozTopPageList }>) => void;
    setRankingCount: (view: CachedView<{ count: MozRankingCount }>) => void;
    setRankingList: (
      view: CachedView<{ keywords: MozRankingKeywordList }>,
    ) => void;
    setCompetitors: (
      view: CachedView<{ competitors: MozCompetitorList }>,
    ) => void;
    setIntersect: (view: CachedView<{ intersect: MozIntersectList }>) => void;
    setCompetitorJobId: (id: string | null) => void;
  },
) {
  if (!result.ok) {
    if ("section" in result && result.section) {
      setters.setErrors((prev) => ({
        ...prev,
        [result.section]: result.reason,
      }));
    }
    applyOverviewLedger(result, setters.setLedger);
    return;
  }
  applyOverviewLedger(result, setters.setLedger);
  if (!("section" in result)) return;
  setters.setErrors((prev) => ({ ...prev, [result.section]: undefined }));
  if (result.section === "top_pages" && "topPages" in result) {
    setters.setTopPages({
      fromCache: result.fromCache,
      pulledAt: result.pulledAt,
      rowsCharged: result.rowsCharged,
      topPages: result.topPages,
    });
  }
  if (result.section === "ranking" && "countError" in result) {
    setters.setErrors((prev) => ({
      ...prev,
      count: result.countError,
      list: result.listError,
    }));
    if (result.count) {
      setters.setRankingCount({
        fromCache: result.count.fromCache,
        pulledAt: result.count.pulledAt,
        rowsCharged: result.count.rowsCharged,
        count: result.count.count,
      });
    }
    if (result.keywords) {
      setters.setRankingList({
        fromCache: result.keywords.fromCache,
        pulledAt: result.keywords.pulledAt,
        rowsCharged: result.keywords.rowsCharged,
        keywords: result.keywords.keywords,
      });
    }
  }
  if (result.section === "competitors") {
    if (
      "pending" in result &&
      result.pending === true &&
      "asyncId" in result &&
      result.asyncId
    ) {
      setters.setCompetitorJobId(result.asyncId);
      return;
    }
    if ("competitors" in result && result.competitors) {
      setters.setCompetitorJobId(null);
      setters.setCompetitors({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        competitors: result.competitors,
      });
    }
  }
  if (result.section === "intersect" && "intersect" in result) {
    setters.setIntersect({
      fromCache: result.fromCache,
      pulledAt: result.pulledAt,
      rowsCharged: result.rowsCharged,
      intersect: result.intersect,
    });
  }
}
