import { type FormEvent } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { pageHead } from "@/client/lib/pageHead";
import {
  getSerpApiStatus,
  runLiveSerpCheck,
} from "@/serverFunctions/seoUnoSerpApi";
import {
  SERPAPI_ENGINES,
  type SerpApiEngine,
  type SerpApiResult,
} from "@/seo-uno/serpapi";

export const Route = createFileRoute("/_app/p/$projectId/live-serp")({
  head: () => pageHead("Live SERP check"),
  component: LiveSerpPage,
});

function readFormString(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
}

function LiveSerpPage() {
  const { projectId } = Route.useParams();
  const status = useQuery({
    queryKey: ["seo-uno", "serpapi", projectId],
    queryFn: () => getSerpApiStatus({ data: { projectId } }),
  });
  const data = status.data;
  const check = useMutation({
    mutationFn: (input: {
      engine: SerpApiEngine;
      query: string;
      location: string;
    }) => runLiveSerpCheck({ data: { projectId, ...input } }),
  });
  const result: SerpApiResult | undefined = check.data;

  function onCheck(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data?.connected) return;
    const form = new FormData(event.currentTarget);
    const query = readFormString(form, "query").trim();
    const location = readFormString(form, "location").trim();
    const engineValue = readFormString(form, "engine") || "google";
    const engine = SERPAPI_ENGINES.find((item) => item === engineValue);
    if (!query || !engine) return;
    check.mutate({ engine, query, location });
  }

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Live SERP check</h1>
        <p className="text-sm opacity-70">
          Competitor rankings and SERP features (AI Overviews, People Also Ask,
          featured snippets, local pack) plus Google Shopping, Amazon, Walmart
          and eBay results. Flagged off and mocked until SERPAPI_API_KEY is set.
          Hard monthly cap (SERPAPI_MONTHLY_CAP, default 250). 24h cache by
          engine, query and location does not count against the cap. Every row
          shows source, provider and pulled_at. Metrics are never invented.
        </p>
      </div>
      {status.isLoading ? (
        <p className="text-sm">Checking flag…</p>
      ) : status.isError ? (
        <div className="o-notice" role="alert">
          <span>
            {status.error instanceof Error
              ? status.error.message
              : "Could not load SerpApi status"}
          </span>
        </div>
      ) : data ? (
        <>
          <section className="o-panel o-thick flex flex-col gap-2 p-4">
            <p className="text-xs opacity-70" data-testid="serpapi-provenance">
              Source: {data.source} · Provider: {data.provider} · Pulled at: —
              (no live pull)
            </p>
            <div className="o-notice" role="status">
              <span>{data.reason}</span>
            </div>
            <p className="text-sm opacity-70">
              Flag: {data.flaggedOn ? "on" : "off"} · Key present:{" "}
              {data.hasKey ? "yes" : "no"} · Connected:{" "}
              {data.connected ? "yes" : "no"} · Monthly cap: {data.monthlyCap} ·
              Used: {data.searchesUsed} · Searches left: {data.searchesLeft}
            </p>
          </section>
          <section className="o-panel o-thick flex flex-col gap-3 p-4">
            <form className="flex flex-col gap-3" onSubmit={onCheck}>
              <h2 className="text-base font-medium">Check a query</h2>
              <p className="text-sm opacity-70">
                The form stays disabled while the flag is off or the key is
                missing. This page does not make live SerpApi calls in the
                mocked state, and it does not invent rankings or features.
              </p>
              <label className="flex flex-col gap-1 text-sm">
                Query
                <input
                  className="o-input w-full"
                  name="query"
                  defaultValue="thankful vibe"
                  disabled={!data.connected}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Location
                <input
                  className="o-input w-full"
                  name="location"
                  defaultValue="United States"
                  disabled={!data.connected}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm">
                Engine
                <select
                  className="o-input w-full"
                  name="engine"
                  defaultValue="google"
                  disabled={!data.connected}
                >
                  {SERPAPI_ENGINES.map((engine) => (
                    <option key={engine} value={engine}>
                      {engine}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="submit"
                className="o-btn o-btn-primary w-fit"
                disabled={!data.connected || check.isPending}
              >
                Run live SERP check
              </button>
            </form>
          </section>
          <section className="o-panel o-thick flex flex-col gap-2 p-4">
            <h2 className="text-base font-medium">Results</h2>
            <p className="text-sm opacity-70">
              Mocked / not-connected: no rows. A live or cached result will list
              competitor rankings, SERP features, and shopping engine rows, each
              with source, provider and pulled_at.
            </p>
            {result ? (
              <>
                <p className="text-xs opacity-70">
                  Source: {result.source} · Provider: {result.provider} · Pulled
                  at: {result.pulledAt ?? "—"}
                  {result.fromCache ? " · from cache" : ""}
                </p>
                <p className="text-sm opacity-70">{result.reason}</p>
                {result.rows.length === 0 ? (
                  <p className="text-sm" data-testid="serpapi-empty">
                    No rows returned.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2 text-sm">
                    {result.rows.map((row, index) => (
                      <li key={`${row.kind}-${index}`}>
                        {row.kind} · {row.kind === "feature" ? row.feature : ""}
                        {row.title ? ` · ${row.title}` : ""} · {row.pulledAt}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="text-sm" data-testid="serpapi-empty">
                No results (not connected, no live pull).
              </p>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
