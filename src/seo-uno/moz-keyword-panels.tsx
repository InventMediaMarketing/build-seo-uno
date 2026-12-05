import {
  MOZ_LIST_LIMIT,
  MOZ_METHOD_KEYWORD_METRICS,
  MOZ_METHOD_KEYWORD_SERP,
  MOZ_METHOD_KEYWORD_SUGGEST,
  MOZ_ROW_COST,
} from "@/seo-uno/moz";
import {
  formatMozMetric,
  formatMozRelevance,
  formatMozTimestamp,
  mozSourceLine,
} from "@/seo-uno/moz-display";
import { PullButton, type CachedView } from "@/seo-uno/moz-hub-widgets";
import {
  isProjectSerpRow,
  type MozKeywordMetrics,
  type MozSerpView,
  type MozSuggestionList,
} from "@/seo-uno/moz-keyword-parse";

function Empty({ children }: { children: string }) {
  return <p className="text-sm opacity-70">{children}</p>;
}

function Source({
  method,
  pulledAt,
  fromCache,
  rowsCharged,
}: {
  method: string;
  pulledAt: string;
  fromCache: boolean;
  rowsCharged: number;
}) {
  return (
    <p className="text-xs opacity-70">
      {mozSourceLine({ method, pulledAt, fromCache, rowsCharged })}
    </p>
  );
}

function ErrorNote({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <div className="o-notice" role="alert">
      <span>{error}</span>
    </div>
  );
}

function IntentBlock({ metrics }: { metrics: MozKeywordMetrics }) {
  if (!metrics.intentPresent) {
    return <p className="text-sm">Intent: —</p>;
  }
  const primary =
    metrics.primaryIntents.length > 0 ? metrics.primaryIntents.join(", ") : "—";
  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm">Primary intent: {primary}</p>
      {metrics.allIntents.length > 0 ? (
        <ul className="text-sm">
          {metrics.allIntents.map((item, index) => (
            <li key={`${item.label ?? "intent"}-${index}`}>
              {item.label ?? "—"}: {formatMozMetric(item.score)}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function MetricsFields({
  metrics,
  collectedAt,
}: {
  metrics: MozKeywordMetrics;
  collectedAt?: string | null;
}) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-3">
      <div>
        <dt className="opacity-70">Search volume</dt>
        <dd>{formatMozMetric(metrics.volume)}</dd>
      </div>
      <div>
        <dt className="opacity-70">Difficulty</dt>
        <dd>{formatMozMetric(metrics.difficulty)}</dd>
      </div>
      <div>
        <dt className="opacity-70">Organic CTR</dt>
        <dd>{formatMozMetric(metrics.organicCtr)}</dd>
      </div>
      <div>
        <dt className="opacity-70">Priority</dt>
        <dd>{formatMozMetric(metrics.priority)}</dd>
      </div>
      <div className="col-span-2 sm:col-span-3">
        <dt className="opacity-70">Intent</dt>
        <dd>
          <IntentBlock metrics={metrics} />
        </dd>
      </div>
      <div className="col-span-2 sm:col-span-3">
        <dt className="opacity-70">Collected at</dt>
        <dd>{formatMozTimestamp(collectedAt ?? metrics.collectedAt)}</dd>
      </div>
    </dl>
  );
}

export function KeywordMetricsPanel(props: {
  view: CachedView<{ metrics: MozKeywordMetrics }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Keyword metrics</h2>
      <p className="text-sm opacity-70">
        Volume, difficulty, and intent come from one Moz method (
        {MOZ_METHOD_KEYWORD_METRICS}), so they share this button.
      </p>
      <PullButton
        title="keyword metrics"
        rows={MOZ_ROW_COST.kwMetrics}
        upTo
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <Source
            method={MOZ_METHOD_KEYWORD_METRICS}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          <MetricsFields metrics={view.metrics} />
        </>
      ) : (
        <Empty>Pull to load volume, difficulty, and intent from Moz.</Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}

export function KeywordSuggestionsPanel(props: {
  view: CachedView<{ suggestions: MozSuggestionList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  const rows = view?.suggestions.rows ?? [];
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Suggestions</h2>
      <PullButton
        title="suggestions"
        rows={MOZ_ROW_COST.kwSuggest}
        upTo
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <Source
            method={MOZ_METHOD_KEYWORD_SUGGEST}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          {rows.length === 0 ? (
            <Empty>Moz did not return suggestions for this keyword.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="o-table text-sm">
                <thead>
                  <tr>
                    <th>Keyword</th>
                    <th>Relevance</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <tr key={`${row.keyword ?? "suggestion"}-${String(index)}`}>
                      <td>{row.keyword ?? "—"}</td>
                      <td>{formatMozRelevance(row.relevance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <Empty>
          {`Pull to load up to ${MOZ_LIST_LIMIT} related keywords from Moz. This job can take up to a few minutes.`}
        </Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}

function SerpRowCells({
  row,
  projectDomain,
}: {
  row: MozSerpView["rows"][number];
  projectDomain: string | null;
}) {
  const highlight = isProjectSerpRow(row, projectDomain);
  const sitelinks =
    row.sitelinkCount !== null
      ? String(row.sitelinkCount)
      : row.hasSitelinks
        ? "has sitelinks"
        : "—";
  return (
    <tr className={highlight ? "font-medium" : undefined}>
      <td>{formatMozMetric(row.rank ?? row.positionIndex)}</td>
      <td>{row.type ?? "—"}</td>
      <td>
        {row.question ? <div>{row.question}</div> : null}
        {row.title ?? "—"}
      </td>
      <td>
        {row.url ? (
          <a href={row.url} className="underline" rel="noreferrer">
            {row.displayedPath ?? row.url}
          </a>
        ) : (
          (row.displayedPath ?? "—")
        )}
      </td>
      <td>{formatMozMetric(row.domainAuthority)}</td>
      <td>{formatMozMetric(row.pageAuthority)}</td>
      <td>{formatMozMetric(row.brandAuthority)}</td>
      <td>{sitelinks}</td>
    </tr>
  );
}

export function KeywordSerpPanel(props: {
  view: CachedView<{ serp: MozSerpView }> | null;
  connected: boolean;
  pending: boolean;
  projectDomain: string | null;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  const rows = view?.serp.rows ?? [];
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Stored SERP</h2>
      <PullButton
        title="stored SERP"
        rows={MOZ_ROW_COST.kwSerp}
        upTo
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <Source
            method={MOZ_METHOD_KEYWORD_SERP}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          <p className="text-xs opacity-70">
            SERP collected at {formatMozTimestamp(view.pulledAt)}
          </p>
          <h3 className="text-sm font-medium">Keyword metrics on this SERP</h3>
          <MetricsFields
            metrics={view.serp.metrics}
            collectedAt={view.pulledAt}
          />
          {rows.length === 0 ? (
            <Empty>Moz has no stored SERP results for this keyword.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="o-table text-sm">
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Type</th>
                    <th>Title</th>
                    <th>URL / path</th>
                    <th>DA</th>
                    <th>PA</th>
                    <th>Brand authority</th>
                    <th>Sitelinks</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, index) => (
                    <SerpRowCells
                      key={`${row.url ?? row.title ?? "row"}-${index}`}
                      row={row}
                      projectDomain={props.projectDomain}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.some((row) => row.relatedSearches.length > 0) ? (
            <div>
              <h3 className="text-sm font-medium">Related searches</h3>
              <ul className="text-sm">
                {rows
                  .flatMap((row) => row.relatedSearches)
                  .map((item, index) => (
                    <li key={`${item}-${index}`}>{item}</li>
                  ))}
              </ul>
            </div>
          ) : null}
        </>
      ) : (
        <Empty>Pull to load Moz&apos;s stored SERP for this keyword.</Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}
