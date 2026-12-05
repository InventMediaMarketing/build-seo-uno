import { createFileRoute } from "@tanstack/react-router";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { pageHead } from "@/client/lib/pageHead";
import { runPagespeed } from "@/serverFunctions/seoUnoPagespeed";
import type { PsiResult, PsiStrategy } from "@/seo-uno/pagespeed";

export const Route = createFileRoute("/_app/p/$projectId/pagespeed")({
  head: () => pageHead("PageSpeed + CrUX"),
  component: PagespeedPage,
});

function formatMs(value: number | null): string {
  if (value === null) return "—";
  return value >= 1000
    ? `${(value / 1000).toFixed(2)} s`
    : `${Math.round(value)} ms`;
}

function formatCls(value: number | null): string {
  if (value === null) return "—";
  return value.toFixed(3);
}

function Provenance({ result }: { result: PsiResult }) {
  return (
    <p className="text-xs opacity-70">
      Source: {result.source} · Provider: {result.provider} · Pulled at:{" "}
      {new Date(result.pulledAt).toLocaleString("en-US", {
        timeZone: "America/New_York",
      })}{" "}
      ET · Strategy: {result.strategy} · URL: {result.url}
    </p>
  );
}

function LabTable({ result }: { result: Extract<PsiResult, { ok: true }> }) {
  const { lab } = result;
  return (
    <table className="table table-sm">
      <thead>
        <tr>
          <th>Lab metric (Lighthouse)</th>
          <th>Value</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>Performance score</td>
          <td>{lab.performanceScore ?? "—"}</td>
        </tr>
        <tr>
          <td>LCP</td>
          <td>{formatMs(lab.lcpMs)}</td>
        </tr>
        <tr>
          <td>INP</td>
          <td>{formatMs(lab.inpMs)}</td>
        </tr>
        <tr>
          <td>CLS</td>
          <td>{formatCls(lab.cls)}</td>
        </tr>
        <tr>
          <td>FCP</td>
          <td>{formatMs(lab.fcpMs)}</td>
        </tr>
        <tr>
          <td>TBT</td>
          <td>{formatMs(lab.tbtMs)}</td>
        </tr>
        <tr>
          <td>Speed Index</td>
          <td>{formatMs(lab.speedIndexMs)}</td>
        </tr>
      </tbody>
    </table>
  );
}

function FieldTable({
  title,
  field,
}: {
  title: string;
  field: Extract<PsiResult, { ok: true }>["field"];
}) {
  if (!field) {
    return (
      <p className="text-sm opacity-70">
        {title}: no CrUX field data in this response (not invented).
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm font-medium">
        {title}
        {field.overallCategory ? ` · ${field.overallCategory}` : ""}
      </p>
      <table className="table table-sm">
        <thead>
          <tr>
            <th>Field metric (CrUX)</th>
            <th>Percentile</th>
            <th>Category</th>
          </tr>
        </thead>
        <tbody>
          {field.metrics.map((metric) => (
            <tr key={metric.id}>
              <td>{metric.id}</td>
              <td>{metric.percentile ?? "—"}</td>
              <td>{metric.category ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ResultCard({ result }: { result: PsiResult }) {
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-lg font-semibold capitalize">{result.strategy}</h2>
      <Provenance result={result} />
      {result.blocked ? (
        <div className="o-notice" role="alert">
          <span>{result.reason}</span>
        </div>
      ) : (
        <>
          <LabTable result={result} />
          <FieldTable title="URL field data" field={result.field} />
          <FieldTable title="Origin field data" field={result.originField} />
        </>
      )}
    </section>
  );
}

function PagespeedPage() {
  const { projectId } = Route.useParams();
  const [url, setUrl] = useState("");
  const [results, setResults] = useState<PsiResult[]>([]);

  const run = useMutation({
    mutationFn: async () => {
      const strategies: PsiStrategy[] = ["mobile", "desktop"];
      const collected: PsiResult[] = [];
      for (const strategy of strategies) {
        const result = await runPagespeed({
          data: { projectId, url: url.trim() || undefined, strategy },
        });
        if ("error" in result) {
          throw new Error(result.error);
        }
        collected.push(result);
      }
      return collected;
    },
    onSuccess: (next) => setResults(next),
  });

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-4 p-6">
      <div>
        <h1 className="text-2xl font-semibold">PageSpeed + CrUX</h1>
        <p className="text-sm opacity-70">
          Per-URL lab (Lighthouse) and field (CrUX) Core Web Vitals, mobile and
          desktop. Keyless PageSpeed Insights calls. Metrics are never invented
          — a dash means PSI did not return that value. This page only runs when
          you click Run (two calls, mobile then desktop).
        </p>
      </div>

      <form
        className="flex flex-col gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run.mutate();
        }}
      >
        <label className="text-sm font-medium" htmlFor="psi-url">
          URL (defaults to the project website)
        </label>
        <input
          id="psi-url"
          className="o-input w-full"
          style={{ border: "1px solid #c9cdd3", borderRadius: 6, padding: 8 }}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://thankfulvibe.com/"
        />
        <button
          type="submit"
          className="o-btn o-btn-primary w-fit"
          disabled={run.isPending}
        >
          {run.isPending
            ? "Running mobile, then desktop…"
            : "Run mobile + desktop"}
        </button>
      </form>

      {run.isError ? (
        <div className="o-notice" role="alert">
          <span>
            {run.error instanceof Error ? run.error.message : "Run failed"}
          </span>
        </div>
      ) : null}

      {results.map((result) => (
        <ResultCard
          key={`${result.strategy}-${result.pulledAt}`}
          result={result}
        />
      ))}
    </div>
  );
}
