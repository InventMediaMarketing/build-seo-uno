import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { pageHead } from "@/client/lib/pageHead";
import { getMozSiteMetrics, getMozStatus } from "@/serverFunctions/seoUnoMoz";

export const Route = createFileRoute("/_app/p/$projectId/moz")({
  head: () => pageHead("Moz"),
  component: MozPage,
});

function formatMetric(value: number | null): string {
  return value === null ? "—" : String(value);
}

function MozPage() {
  const { projectId } = Route.useParams();
  const status = useQuery({
    queryKey: ["seo-uno", "moz", "status", projectId],
    queryFn: () => getMozStatus({ data: { projectId } }),
  });
  const connected = status.data?.connected === true;
  const metrics = useQuery({
    queryKey: ["seo-uno", "moz", "site-metrics", projectId],
    queryFn: () => getMozSiteMetrics({ data: { projectId } }),
    enabled: connected,
  });
  const data = metrics.data ?? status.data;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Moz</h1>
        <p className="text-sm opacity-70">
          URL/domain metrics from Moz (domain authority, page authority, spam
          score). One row per distinct site per UTC month; the same site is not
          re-pulled in the month. Brand authority and keyword metrics are not
          requested here.
        </p>
      </div>
      {status.isLoading ? (
        <p className="text-sm">Checking Moz status…</p>
      ) : status.isError ? (
        <div className="o-notice" role="alert">
          <span>
            {status.error instanceof Error
              ? status.error.message
              : "Could not load Moz status"}
          </span>
        </div>
      ) : data ? (
        <section className="o-panel o-thick flex flex-col gap-3 p-4">
          <p className="text-xs opacity-70">
            Source: {data.source} · Provider: {data.provider} · Pulled at:{" "}
            {"pulledAt" in data && data.pulledAt ? data.pulledAt : "—"}
          </p>
          <p className="text-sm font-medium">
            Rows used this month: {data.rowsUsed} / {data.monthlyRowCap}
            {"rowsLeft" in data ? ` (${data.rowsLeft} left)` : ""}
          </p>
          <p className="text-sm opacity-70">
            Flag: {data.flaggedOn ? "on" : "off"} · Token present:{" "}
            {data.hasToken ? "yes" : "no"} · Connected:{" "}
            {data.connected ? "yes" : "no"} · Min interval: {data.minIntervalMs}{" "}
            ms
          </p>
          {connected && metrics.isLoading ? (
            <p className="text-sm">Loading site metrics…</p>
          ) : null}
          {metrics.isError ? (
            <div className="o-notice" role="alert">
              <span>
                {metrics.error instanceof Error
                  ? metrics.error.message
                  : "Could not load Moz site metrics"}
              </span>
            </div>
          ) : null}
          {"metrics" in data && data.ok ? (
            <dl className="grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="opacity-70">Domain authority</dt>
                <dd className="text-lg font-semibold">
                  {formatMetric(data.metrics.domainAuthority)}
                </dd>
              </div>
              <div>
                <dt className="opacity-70">Page authority</dt>
                <dd className="text-lg font-semibold">
                  {formatMetric(data.metrics.pageAuthority)}
                </dd>
              </div>
              <div>
                <dt className="opacity-70">Spam score</dt>
                <dd className="text-lg font-semibold">
                  {formatMetric(data.metrics.spamScore)}
                </dd>
              </div>
            </dl>
          ) : null}
          {"query" in data && data.query ? (
            <p className="text-sm opacity-70">Site: {data.query}</p>
          ) : null}
          {"fromCache" in data && data.ok ? (
            <p className="text-sm opacity-70">
              {data.fromCache
                ? "Served from the monthly cache (0 rows charged)."
                : `Live lookup charged ${data.rowsCharged} row.`}
            </p>
          ) : null}
          {data.reason && data.reason !== "connected" ? (
            <div
              className="o-notice"
              role={metrics.data && !metrics.data.ok ? "alert" : "status"}
            >
              <span>{data.reason}</span>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
