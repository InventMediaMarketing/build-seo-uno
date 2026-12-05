import {
  mozLedgerAndQuotaLine,
  vendorQuotaFromPage,
} from "@/seo-uno/moz-display";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
  getMozBacklinks,
  pullMozBacklinksSection,
} from "@/serverFunctions/seoUnoMozBacklinks";
import { MOZ_ROW_COST } from "@/seo-uno/moz";
import {
  LinksPanel,
  LinkingDomainsPanel,
} from "@/seo-uno/moz-backlinks-panels";
import { AnchorsPanel, GainedLostPanel } from "@/seo-uno/moz-backlinks-more";
import type { CachedView } from "@/seo-uno/moz-hub-widgets";
import type {
  MozAnchorList,
  MozGainedList,
  MozLinkList,
  MozLinkingDomainList,
  MozLostList,
} from "@/seo-uno/moz-backlinks-parse";

type BacklinksSection = "links" | "linking_domains" | "anchors" | "gained_lost";

export function MozBacklinksSection({ projectId }: { projectId: string }) {
  const page = useQuery({
    queryKey: ["seo-uno", "moz", "backlinks", projectId],
    queryFn: () => getMozBacklinks({ data: { projectId } }),
  });
  const [links, setLinks] = useState<CachedView<{
    links: MozLinkList;
  }> | null>(null);
  const [linkingDomains, setLinkingDomains] = useState<CachedView<{
    linkingDomains: MozLinkingDomainList;
  }> | null>(null);
  const [anchors, setAnchors] = useState<CachedView<{
    anchors: MozAnchorList;
  }> | null>(null);
  const [gained, setGained] = useState<CachedView<{
    gained: MozGainedList;
  }> | null>(null);
  const [lost, setLost] = useState<CachedView<{
    lost: MozLostList;
  }> | null>(null);
  const [errors, setErrors] = useState<
    Partial<Record<BacklinksSection, string>> & {
      gained?: string;
      lost?: string;
    }
  >({});
  const [ledger, setLedger] = useState<{
    rowsUsed: number;
    rowsLeft: number;
    monthlyRowCap: number;
  } | null>(null);
  const [pendingSection, setPendingSection] = useState<BacklinksSection | null>(
    null,
  );

  const pull = useMutation({
    mutationFn: (input: { section: BacklinksSection; force: boolean }) =>
      pullMozBacklinksSection({
        data: {
          projectId,
          section: input.section,
          force: input.force,
        },
      }),
    onSuccess: applyPullResult,
    onSettled: () => setPendingSection(null),
  });

  function applyPullResult(
    result: Awaited<ReturnType<typeof pullMozBacklinksSection>>,
  ) {
    if (!result.ok) {
      if ("section" in result && result.section) {
        setErrors((prev) => ({ ...prev, [result.section]: result.reason }));
      }
      if ("rowsUsed" in result) {
        setLedger({
          rowsUsed: result.rowsUsed,
          rowsLeft: result.rowsLeft,
          monthlyRowCap: result.monthlyRowCap,
        });
      }
      return;
    }
    setLedger({
      rowsUsed: result.rowsUsed,
      rowsLeft: result.rowsLeft,
      monthlyRowCap: result.monthlyRowCap,
    });
    setErrors((prev) => ({ ...prev, [result.section]: undefined }));
    if (result.section === "links" && "links" in result) {
      setLinks({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        links: result.links,
      });
    }
    if (result.section === "linking_domains" && "linkingDomains" in result) {
      setLinkingDomains({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        linkingDomains: result.linkingDomains,
      });
    }
    if (result.section === "anchors" && "anchors" in result) {
      setAnchors({
        fromCache: result.fromCache,
        pulledAt: result.pulledAt,
        rowsCharged: result.rowsCharged,
        anchors: result.anchors,
      });
    }
    if (result.section === "gained_lost") {
      setErrors((prev) => ({
        ...prev,
        gained: result.gainedError,
        lost: result.lostError,
      }));
      if (result.gained) {
        setGained({
          fromCache: result.gained.fromCache,
          pulledAt: result.gained.pulledAt,
          rowsCharged: result.gained.rowsCharged,
          gained: result.gained.gained,
        });
      }
      if (result.lost) {
        setLost({
          fromCache: result.lost.fromCache,
          pulledAt: result.lost.pulledAt,
          rowsCharged: result.lost.rowsCharged,
          lost: result.lost.lost,
        });
      }
    }
  }

  const data = page.data;
  const linksView = links ?? data?.cached.links ?? null;
  const linkingView = linkingDomains ?? data?.cached.linkingDomains ?? null;
  const anchorsView = anchors ?? data?.cached.anchors ?? null;
  const gainedView = gained ?? data?.cached.gained ?? null;
  const lostView = lost ?? data?.cached.lost ?? null;
  const rowsUsed = ledger?.rowsUsed ?? data?.rowsUsed ?? 0;
  const rowsLeft = ledger?.rowsLeft ?? data?.rowsLeft ?? 0;
  const cap = ledger?.monthlyRowCap ?? data?.monthlyRowCap ?? 0;
  const connected = data?.connected === true;
  const missingGainedLost = (gainedView ? 0 : 1) + (lostView ? 0 : 1);
  const gainedLostRows =
    missingGainedLost === 0
      ? MOZ_ROW_COST.gained + MOZ_ROW_COST.lost
      : missingGainedLost * MOZ_ROW_COST.gained;

  function requestPull(section: BacklinksSection, force: boolean) {
    setPendingSection(section);
    pull.mutate({ section, force });
  }

  return (
    <div className="flex w-full flex-col gap-[length:var(--o-gap)]">
      <header className="flex flex-col gap-1">
        <h2 className="text-lg font-medium">Moz backlinks</h2>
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
        <p className="text-sm">Checking Moz backlinks cache…</p>
      ) : (
        <>
          <LinksPanel
            view={linksView}
            connected={connected}
            pending={pendingSection === "links"}
            error={errors.links}
            onPull={() => requestPull("links", false)}
            onRefresh={() => requestPull("links", true)}
          />
          <LinkingDomainsPanel
            view={linkingView}
            connected={connected}
            pending={pendingSection === "linking_domains"}
            error={errors.linking_domains}
            onPull={() => requestPull("linking_domains", false)}
            onRefresh={() => requestPull("linking_domains", true)}
          />
          <AnchorsPanel
            view={anchorsView}
            connected={connected}
            pending={pendingSection === "anchors"}
            error={errors.anchors}
            onPull={() => requestPull("anchors", false)}
            onRefresh={() => requestPull("anchors", true)}
          />
          <GainedLostPanel
            gained={gainedView}
            lost={lostView}
            connected={connected}
            pending={pendingSection === "gained_lost"}
            error={errors.gained_lost}
            gainedError={errors.gained}
            lostError={errors.lost}
            reservedRows={gainedLostRows}
            onPull={() => requestPull("gained_lost", false)}
            onRefresh={() => requestPull("gained_lost", true)}
          />
        </>
      )}
    </div>
  );
}
