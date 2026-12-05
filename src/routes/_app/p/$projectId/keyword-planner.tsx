import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { pageHead } from "@/client/lib/pageHead";
import {
  getKeywordPlannerFeedStatus,
  lookupKeywordPlannerIdeas,
  lookupKeywordPlannerMetrics,
} from "@/serverFunctions/seoUnoKeywordPlanner";

export const Route = createFileRoute("/_app/p/$projectId/keyword-planner")({
  head: () => pageHead("Keyword Planner"),
  component: KeywordPlannerPage,
});

type Mode = "ideas" | "metrics";

function micros(value: number | null) {
  return value === null ? "—" : `$${(value / 1_000_000).toFixed(2)}`;
}

function KeywordPlannerPage() {
  const { projectId } = Route.useParams();
  const [mode, setMode] = useState<Mode>("ideas");
  const [input, setInput] = useState("");
  const status = useQuery({
    queryKey: ["seo-uno", "keyword-planner-status", projectId],
    queryFn: () => getKeywordPlannerFeedStatus({ data: { projectId } }),
  });
  const lookup = useMutation({
    mutationFn: (keywords: string[]) =>
      mode === "ideas"
        ? lookupKeywordPlannerIdeas({
            data: { projectId, input: { keywords: keywords.slice(0, 20) } },
          })
        : lookupKeywordPlannerMetrics({
            data: { projectId, input: { keywords } },
          }),
  });

  const connected = status.data?.connected ?? false;
  const result = lookup.data;

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">
          Keyword Planner (Google Ads API)
        </h1>
        <p className="text-sm opacity-70">
          Keyword ideas and approximate monthly search volume straight from
          Google. Free, first-party. Volumes are approximate and shown exactly
          as Google returns them.
        </p>
      </div>

      {status.isLoading ? (
        <p className="text-sm">Checking connection…</p>
      ) : !connected ? (
        <div className="o-notice" role="status" data-testid="kp-not-connected">
          <div className="flex flex-col gap-1">
            <strong>
              Not connected: {status.data?.reason ?? "status unavailable"}
            </strong>
            {status.data && status.data.reasons.length > 1 ? (
              <ul className="list-disc pl-5 text-sm">
                {status.data.reasons.slice(1).map((r) => (
                  <li key={r.code}>{r.message}</li>
                ))}
              </ul>
            ) : null}
            <span className="text-sm opacity-70">
              No Google Ads call is made until Basic access is confirmed and the
              secrets exist. Keywords Everywhere is the volume source meanwhile.
            </span>
          </div>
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
        <div className="flex gap-2 text-sm">
          <label>
            <input
              type="radio"
              name="kp-mode"
              checked={mode === "ideas"}
              onChange={() => setMode("ideas")}
            />{" "}
            Ideas from seed keywords (up to 20)
          </label>
          <label>
            <input
              type="radio"
              name="kp-mode"
              checked={mode === "metrics"}
              onChange={() => setMode("metrics")}
            />{" "}
            Volumes for my list
          </label>
        </div>
        <label className="text-sm font-medium" htmlFor="kp-keywords">
          Keywords (one per line or comma-separated)
        </label>
        <textarea
          id="kp-keywords"
          className="o-textarea min-h-24 w-full"
          style={{ border: "1px solid #c9cdd3", borderRadius: 6, padding: 8 }}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="custom t-shirts"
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

      {result && !("error" in result) && !result.connected ? (
        <div className="o-notice" role="status">
          <span>Not connected: {result.reason}</span>
        </div>
      ) : null}

      {result && !("error" in result) && result.connected ? (
        <div className="flex flex-col gap-2">
          <p className="text-xs opacity-70">
            Source: {result.source} · Provider: {result.provider} · Pulled at:{" "}
            {new Date(result.pulled_at).toLocaleString()}
            {result.cached ? " (cached, 30-day TTL)" : ""}
          </p>
          <p className="text-xs opacity-70">{result.volume_note}</p>
          <div className="overflow-x-auto">
            <table className="table table-sm">
              <thead>
                <tr>
                  <th>Keyword</th>
                  <th>Avg monthly searches (approx.)</th>
                  <th>Competition</th>
                  <th>Index</th>
                  <th>Low bid</th>
                  <th>High bid</th>
                  <th>Pulled at</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.keyword}>
                    <td>{row.keyword}</td>
                    <td>{row.avg_monthly_searches ?? "—"}</td>
                    <td>{row.competition ?? "—"}</td>
                    <td>{row.competition_index ?? "—"}</td>
                    <td>{micros(row.low_top_of_page_bid_micros)}</td>
                    <td>{micros(row.high_top_of_page_bid_micros)}</td>
                    <td>{new Date(row.pulled_at).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {result.next_page_token ? (
            <p className="text-xs opacity-70">
              More ideas are available. Use the REST or MCP page token to
              continue.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
