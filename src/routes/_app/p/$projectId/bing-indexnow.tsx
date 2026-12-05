import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { pageHead } from "@/client/lib/pageHead";
import { getBingIndexNowStatus } from "@/serverFunctions/seoUnoBingIndexNow";
import type { FeedStatus } from "@/seo-uno/bing-indexnow";

export const Route = createFileRoute("/_app/p/$projectId/bing-indexnow")({
  head: () => pageHead("Bing + IndexNow"),
  component: BingIndexNowPage,
});

function StatusCard({ title, status }: { title: string; status: FeedStatus }) {
  return (
    <section className="o-panel o-thick flex flex-col gap-2 p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      <p className="text-xs opacity-70">
        Source: {status.source} · Provider: {status.provider} · Pulled at:{" "}
        {status.pulledAt ?? "—"} (no live pull)
      </p>
      <div className="o-notice" role="status">
        <span>{status.reason}</span>
      </div>
      <p className="text-sm opacity-70">
        Flag: {status.flaggedOn ? "on" : "off"} · Connected:{" "}
        {status.connected ? "yes" : "no"} · Rows: {status.rows.length}
      </p>
    </section>
  );
}

function BingIndexNowPage() {
  const { projectId } = Route.useParams();
  const status = useQuery({
    queryKey: ["seo-uno", "bing-indexnow", projectId],
    queryFn: () => getBingIndexNowStatus({ data: { projectId } }),
  });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Bing Webmaster + IndexNow</h1>
        <p className="text-sm opacity-70">
          Adapters are behind a feature flag that stays off and mocked. They
          need a Bing API key and an IndexNow key file on each site, which Giaco
          or Webby will set up later. This page does not call Bing or IndexNow,
          and it does not change WordPress or DNS.
        </p>
      </div>
      {status.isLoading ? (
        <p className="text-sm">Checking flag…</p>
      ) : status.isError ? (
        <div className="o-notice" role="alert">
          <span>
            {status.error instanceof Error
              ? status.error.message
              : "Could not load status"}
          </span>
        </div>
      ) : status.data ? (
        <>
          <StatusCard title="Bing Webmaster Tools" status={status.data.bing} />
          <StatusCard title="IndexNow" status={status.data.indexNow} />
        </>
      ) : null}
    </div>
  );
}
