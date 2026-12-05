import {
  MOZ_METHOD_INDEX,
  MOZ_METHOD_QUOTA,
  MOZ_ROW_COST,
} from "@/seo-uno/moz";
import {
  formatMozMetric,
  formatMozSpamScore,
  formatMozTimestamp,
  formatMozUnixSeconds,
  mozSourceLine,
} from "@/seo-uno/moz-display";
import type {
  MozIndexFreshness,
  MozQuotaSlice,
  MozSiteMetrics,
} from "@/seo-uno/moz-parse";
import {
  MetricDl,
  PullButton,
  SuggestionNote,
  type CachedView,
} from "@/seo-uno/moz-hub-widgets";

export function QuotaPanel(props: {
  dataQuota: {
    pulledAt: string;
    quota: MozQuotaSlice;
  } | null;
  mozscapeQuota: {
    quota: MozQuotaSlice;
  } | null;
  index: { pulledAt: string; index: MozIndexFreshness } | null;
  quotaError: string | null;
  used: number | undefined;
  left: number | undefined;
  monthlyRowCap: number;
  flaggedOn: boolean;
  hasToken: boolean;
  connected: boolean;
  minIntervalMs: number;
  query?: string;
  reason: string;
}) {
  const dataQuota = props.dataQuota?.quota ?? null;
  return (
    <section className="o-panel o-thick flex flex-col gap-2 p-4">
      <h2 className="text-base font-medium">Quota and index freshness</h2>
      <p className="text-xs opacity-70">
        {mozSourceLine({
          method: `${MOZ_METHOD_QUOTA} / ${MOZ_METHOD_INDEX}`,
          pulledAt: props.dataQuota?.pulledAt ?? props.index?.pulledAt ?? null,
          fromCache: false,
          rowsCharged: 0,
        })}
      </p>
      <p className="text-sm">
        App ledger: {props.used ?? "—"} used / {props.monthlyRowCap} cap (
        {props.left ?? "—"} left)
      </p>
      {dataQuota ? (
        <p className="text-sm">
          Moz data rows: {dataQuota.used ?? "—"} used /{" "}
          {dataQuota.allotted ?? "—"} allotted ({dataQuota.remaining ?? "—"}{" "}
          left). Overages:{" "}
          {dataQuota.overage === null ? "—" : dataQuota.overage ? "on" : "off"}.
          Resets: {dataQuota.reset ?? "—"}. Period{" "}
          {formatMozUnixSeconds(dataQuota.periodStart)} →{" "}
          {formatMozUnixSeconds(dataQuota.periodReset)}.
        </p>
      ) : (
        <p className="text-sm opacity-70">
          {props.quotaError ??
            "Quota is available after the Moz flag is on and the token is set."}
        </p>
      )}
      {dataQuota &&
      typeof dataQuota.used === "number" &&
      typeof props.used === "number" &&
      dataQuota.used !== props.used ? (
        <p className="text-sm opacity-70">
          App ledger ({props.used}) and Moz used ({dataQuota.used}) disagree.
          The ledger only counts successful paid pulls this app has made.
        </p>
      ) : null}
      {props.mozscapeQuota ? (
        <p className="text-sm opacity-70">
          Mozscape rows (same pool until proven otherwise):{" "}
          {props.mozscapeQuota.quota.used ?? "—"} used /{" "}
          {props.mozscapeQuota.quota.allotted ?? "—"} allotted.
        </p>
      ) : null}
      <p className="text-sm">
        Moz index id: {props.index?.index.indexId ?? "—"}. Fetched at{" "}
        {formatMozTimestamp(props.index?.pulledAt ?? null)}. Moz does not return
        a last-updated date for the index.
      </p>
      <p className="text-sm opacity-70">
        Flag: {props.flaggedOn ? "on" : "off"} · Token present:{" "}
        {props.hasToken ? "yes" : "no"} · Connected:{" "}
        {props.connected ? "yes" : "no"} · Min interval: {props.minIntervalMs}{" "}
        ms
        {props.query ? ` · Site: ${props.query}` : ""}
      </p>
      {props.reason && props.reason !== "connected" ? (
        <div className="o-notice" role="status">
          <span>{props.reason}</span>
        </div>
      ) : null}
    </section>
  );
}

export function AuthorityOverviewPanel(props: {
  view: CachedView<{ metrics: MozSiteMetrics }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Authority overview</h2>
      <PullButton
        title="authority overview"
        rows={MOZ_ROW_COST.siteMetrics}
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <p className="text-xs opacity-70">
            {mozSourceLine({
              method: "data.site.metrics.fetch",
              pulledAt: view.pulledAt,
              fromCache: view.fromCache,
              rowsCharged: view.rowsCharged,
            })}
          </p>
          <MetricDl
            items={[
              {
                label: "Domain Authority",
                value: formatMozMetric(view.metrics.domainAuthority),
              },
              {
                label: "Page Authority",
                value: formatMozMetric(view.metrics.pageAuthority),
              },
              {
                label: "Spam Score",
                value: formatMozSpamScore(view.metrics.spamScore),
              },
              {
                label: "Link propensity",
                value: formatMozMetric(view.metrics.linkPropensity),
              },
            ]}
          />
          <h3 className="text-sm font-medium">Identity</h3>
          <MetricDl
            items={[
              { label: "Root domain", value: view.metrics.rootDomain ?? "—" },
              { label: "Title", value: view.metrics.title ?? "—" },
              {
                label: "Last crawled",
                value: view.metrics.lastCrawled ?? "—",
              },
              {
                label: "HTTP status",
                value: formatMozMetric(view.metrics.httpCode),
              },
            ]}
          />
          <h3 className="text-sm font-medium">Inbound (root-domain scope)</h3>
          <MetricDl
            items={[
              {
                label: "Linking domains",
                value: formatMozMetric(view.metrics.linkingDomains),
              },
              {
                label: "Indirect linking domains",
                value: formatMozMetric(view.metrics.indirectLinkingDomains),
              },
              {
                label: "Nofollow linking domains",
                value: formatMozMetric(view.metrics.nofollowLinkingDomains),
              },
              {
                label: "Lost linking domains",
                value: formatMozMetric(view.metrics.lostLinkingDomains),
              },
              {
                label: "Linking pages",
                value: formatMozMetric(view.metrics.linkingPages),
              },
              {
                label: "External linking pages",
                value: formatMozMetric(view.metrics.externalLinkingPages),
              },
              {
                label: "External nofollow pages",
                value: formatMozMetric(view.metrics.externalNofollowPages),
              },
              {
                label: "External redirect pages",
                value: formatMozMetric(view.metrics.externalRedirectPages),
              },
              {
                label: "Deleted linking pages",
                value: formatMozMetric(view.metrics.deletedLinkingPages),
              },
              {
                label: "External indirect pages",
                value: formatMozMetric(view.metrics.externalIndirectPages),
              },
            ]}
          />
          <h3 className="text-sm font-medium">Outbound</h3>
          <MetricDl
            items={[
              {
                label: "Outbound domains",
                value: formatMozMetric(view.metrics.outboundDomains),
              },
              {
                label: "Outbound nofollow domains",
                value: formatMozMetric(view.metrics.outboundNofollowDomains),
              },
              {
                label: "Outbound pages",
                value: formatMozMetric(view.metrics.outboundPages),
              },
              {
                label: "Outbound nofollow pages",
                value: formatMozMetric(view.metrics.outboundNofollowPages),
              },
              {
                label: "Pages crawled on this domain",
                value: formatMozMetric(view.metrics.pagesCrawledOnThisDomain),
              },
            ]}
          />
          <SuggestionNote suggestion={view.metrics.suggestion} />
        </>
      ) : (
        <p className="text-sm opacity-70">
          No authority overview yet. Click the button to pull 1 row.
        </p>
      )}
      {props.error ? (
        <div className="o-notice" role="alert">
          <span>{props.error}</span>
        </div>
      ) : null}
    </section>
  );
}
