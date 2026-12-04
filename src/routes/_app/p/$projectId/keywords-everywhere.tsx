import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { pageHead } from "@/client/lib/pageHead";
import {
  getKeywordsEverywhereStatus,
  lookupKeywordsEverywhere,
} from "@/serverFunctions/seoUnoKeywordsEverywhere";

export const Route = createFileRoute("/_app/p/$projectId/keywords-everywhere")({
  head: () => pageHead("Keywords Everywhere"),
  component: KeywordsEverywherePage,
});

function KeywordsEverywherePage() {
  const { projectId } = Route.useParams();
  const [input, setInput] = useState("");
  const status = useQuery({
    queryKey: ["seo-uno", "kwe-status", projectId],
    queryFn: () => getKeywordsEverywhereStatus({ data: { projectId } }),
  });
  const lookup = useMutation({
    mutationFn: (keywords: string[]) =>
      lookupKeywordsEverywhere({ data: { projectId, keywords } }),
  });

  const connected = status.data?.connected ?? false;
  const result = lookup.data;

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">Keywords Everywhere</h1>
        <p className="text-sm opacity-70">
          Keyword volume, CPC and competition from Keywords Everywhere.
        </p>
      </div>

      {status.isLoading ? (
        <p className="text-sm">Checking connection…</p>
      ) : !connected ? (
        <div className="o-notice" role="status">
          <span>
            {status.data?.reason ?? "not connected: no Keywords Everywhere key"}
          </span>
        </div>
      ) : null}

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const keywords = input
            .split(/[\n,]/)
            .map((k) => k.trim())
            .filter(Boolean);
          if (keywords.length > 0) lookup.mutate(keywords);
        }}
      >
        <label className="text-sm font-medium" htmlFor="kwe-keywords">
          Keywords (one per line or comma-separated, up to 100)
        </label>
        <textarea
          id="kwe-keywords"
          className="o-textarea min-h-24 w-full"
          style={{ border: "1px solid #c9cdd3", borderRadius: 6, padding: 8 }}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="seo audit"
        />
        <button
          type="submit"
          className="o-btn o-btn-primary w-fit"
          disabled={!connected || lookup.isPending}
        >
          {lookup.isPending ? "Looking up…" : "Look up"}
        </button>
      </form>

      {result && "error" in result ? (
        <div className="o-notice" role="alert">
          <span>{result.error}</span>
        </div>
      ) : null}

      {result && !("error" in result) && result.connected ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs opacity-70">
            Source: {result.source} · Provider: {result.provider} · Pulled at:{" "}
            {new Date(result.pulledAt).toLocaleString()}
            {result.creditsConsumed !== null
              ? ` · Credits used: ${result.creditsConsumed}`
              : ""}
          </p>
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Keyword</th>
                  <th>Volume</th>
                  <th>CPC</th>
                  <th>Competition</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.keyword}>
                    <td>{row.keyword}</td>
                    <td>{row.volume ?? "—"}</td>
                    <td>
                      {row.cpc === null
                        ? "—"
                        : `${row.currency ?? ""}${row.cpc.toFixed(2)}`}
                    </td>
                    <td>{row.competition ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
