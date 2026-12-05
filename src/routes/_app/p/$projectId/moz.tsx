import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pageHead } from "@/client/lib/pageHead";
import { getMozHub, pullMozHubSection } from "@/serverFunctions/seoUnoMoz";
import { getVendorUsage } from "@/serverFunctions/seoUnoVendorUsage";
import { AuthorityOverviewPanel, QuotaPanel } from "@/seo-uno/moz-hub-overview";
import { VendorUsagePanel } from "@/seo-uno/vendor-usage-panel";
import {
  BrandPanel,
  DistributionsPanel,
  HistoryPanel,
} from "@/seo-uno/moz-hub-panels";
import type {
  MozBrandAuthority,
  MozDistributions,
  MozHistories,
  MozSiteMetrics,
} from "@/seo-uno/moz-parse";

export const Route = createFileRoute("/_app/p/$projectId/moz")({
  head: () => pageHead("Moz"),
  component: MozPage,
});

type HubSection = "site" | "distributions" | "history" | "brand";

type SectionView<T> = {
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
} & T;

function MozPage() {
  const { projectId } = Route.useParams();
  const hub = useQuery({
    queryKey: ["seo-uno", "moz", "hub", projectId],
    queryFn: () => getMozHub({ data: { projectId } }),
  });
  const usage = useQuery({
    queryKey: ["seo-uno", "vendor-usage", projectId],
    queryFn: () => getVendorUsage({ data: { projectId } }),
  });
  const [site, setSite] = useState<SectionView<{
    metrics: MozSiteMetrics;
  }> | null>(null);
  const [distributions, setDistributions] = useState<SectionView<{
    distributions: MozDistributions;
  }> | null>(null);
  const [history, setHistory] = useState<SectionView<{
    histories: MozHistories;
  }> | null>(null);
  const [brand, setBrand] = useState<SectionView<{
    brand: MozBrandAuthority;
  }> | null>(null);
  const [errors, setErrors] = useState<Partial<Record<HubSection, string>>>({});
  const [ledger, setLedger] = useState<{
    rowsUsed: number;
    rowsLeft: number;
  } | null>(null);

  const pull = useMutation({
    mutationFn: (input: { section: HubSection; force: boolean }) =>
      pullMozHubSection({
        data: {
          projectId,
          section: input.section,
          force: input.force,
        },
      }),
    onSuccess: applyPullResult,
  });

  function applyPullResult(
    result: Awaited<ReturnType<typeof pullMozHubSection>>,
  ) {
    if (!result.ok) {
      if ("section" in result && result.section) {
        setErrors((prev) => ({ ...prev, [result.section]: result.reason }));
      }
      return;
    }
    setLedger({ rowsUsed: result.rowsUsed, rowsLeft: result.rowsLeft });
    setErrors((prev) => ({ ...prev, [result.section]: undefined }));
    if (result.section === "site" && "metrics" in result) {
      setSite({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        metrics: result.metrics,
      });
    }
    if (result.section === "distributions" && "distributions" in result) {
      setDistributions({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        distributions: result.distributions,
      });
    }
    if (result.section === "history" && "histories" in result) {
      setHistory({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        histories: result.histories,
      });
    }
    if (result.section === "brand" && "brand" in result) {
      setBrand({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        brand: result.brand,
      });
    }
  }

  if (hub.isLoading) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
        <HubIntro />
        <p className="text-sm">Checking Moz status…</p>
      </div>
    );
  }
  if (hub.isError) {
    return (
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
        <HubIntro />
        <div className="o-notice" role="alert">
          <span>
            {hub.error instanceof Error
              ? hub.error.message
              : "Could not load the Moz hub"}
          </span>
        </div>
      </div>
    );
  }
  if (!hub.data) return null;

  const cached = hub.data.cached;
  const connected = hub.data.connected;
  const pending =
    pull.isPending && pull.variables ? pull.variables.section : null;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <HubIntro />
      {usage.data ? <VendorUsagePanel usage={usage.data} /> : null}
      <QuotaPanel
        dataQuota={hub.data.dataQuota}
        mozscapeQuota={hub.data.mozscapeQuota}
        index={hub.data.index}
        quotaError={hub.data.quotaError}
        used={ledger?.rowsUsed ?? hub.data.rowsUsed}
        left={ledger?.rowsLeft ?? hub.data.rowsLeft}
        monthlyRowCap={hub.data.monthlyRowCap}
        flaggedOn={hub.data.flaggedOn}
        hasToken={hub.data.hasToken}
        connected={connected}
        minIntervalMs={hub.data.minIntervalMs}
        query={hub.data.query}
        reason={hub.data.reason}
      />
      <AuthorityOverviewPanel
        view={site ?? cached.site ?? null}
        connected={connected}
        pending={pending === "site"}
        error={errors.site}
        onPull={() => pull.mutate({ section: "site", force: false })}
        onRefresh={() => pull.mutate({ section: "site", force: true })}
      />
      <DistributionsPanel
        view={distributions ?? cached.distributions ?? null}
        connected={connected}
        pending={pending === "distributions"}
        error={errors.distributions}
        onPull={() => pull.mutate({ section: "distributions", force: false })}
        onRefresh={() => pull.mutate({ section: "distributions", force: true })}
      />
      <HistoryPanel
        view={history ?? cached.history ?? null}
        connected={connected}
        pending={pending === "history"}
        error={errors.history}
        onPull={() => pull.mutate({ section: "history", force: false })}
        onRefresh={() => pull.mutate({ section: "history", force: true })}
      />
      <BrandPanel
        view={brand ?? cached.brand ?? null}
        connected={connected}
        pending={pending === "brand"}
        error={errors.brand}
        onPull={() => pull.mutate({ section: "brand", force: false })}
        onRefresh={() => pull.mutate({ section: "brand", force: true })}
      />
    </div>
  );
}

function HubIntro() {
  return (
    <div>
      <h1 className="text-2xl font-semibold">Moz</h1>
      <p className="text-sm opacity-70">
        Authority hub for this site: Domain Authority, Page Authority, spam
        score, link-quality mix, metric history, Brand Authority, and quota.
        Each paid section pulls only when you click its button. Reopening a
        cached result costs 0 rows. Refresh spends again. Nothing paid
        auto-pulls on page load. Metrics are never invented.
      </p>
    </div>
  );
}
