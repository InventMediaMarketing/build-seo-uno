import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { pageHead } from "@/client/lib/pageHead";
import { getMozStatus } from "@/serverFunctions/seoUnoMoz";

export const Route = createFileRoute("/_app/p/$projectId/moz")({
  head: () => pageHead("Moz"),
  component: MozPage,
});

function MozPage() {
  const { projectId } = Route.useParams();
  const status = useQuery({
    queryKey: ["seo-uno", "moz", projectId],
    queryFn: () => getMozStatus({ data: { projectId } }),
  });
  const data = status.data;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Moz</h1>
        <p className="text-sm opacity-70">
          Moz adapter (flag off, mocked). Planned pulls, in order: URL/domain
          metrics (DA, PA, spam score), brand authority, then keyword metrics.
          Monthly row cap and minimum interval are config vars
          (MOZ_MONTHLY_ROW_CAP default 45, MOZ_MIN_INTERVAL_MS default 10000).
          Monthly cache so the same URL or keyword is never re-pulled in a
          month. No live Moz calls until Roman sets MOZ_API_TOKEN from a secret
          card and the flag is turned on.
        </p>
      </div>
      {status.isLoading ? (
        <p className="text-sm">Checking flag…</p>
      ) : status.isError ? (
        <div className="o-notice" role="alert">
          <span>
            {status.error instanceof Error
              ? status.error.message
              : "Could not load Moz status"}
          </span>
        </div>
      ) : data ? (
        <section className="o-panel o-thick flex flex-col gap-2 p-4">
          <p className="text-xs opacity-70">
            Source: {data.source} · Provider: {data.provider} · Pulled at: — (no
            live pull)
          </p>
          <div className="o-notice" role="status">
            <span>{data.reason}</span>
          </div>
          <p className="text-sm opacity-70">
            Flag: {data.flaggedOn ? "on" : "off"} · Token present:{" "}
            {data.hasToken ? "yes" : "no"} · Connected:{" "}
            {data.connected ? "yes" : "no"} · Monthly row cap:{" "}
            {data.monthlyRowCap} · Min interval: {data.minIntervalMs} ms
          </p>
        </section>
      ) : null}
    </div>
  );
}
