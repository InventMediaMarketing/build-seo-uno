import { useState } from "react";
import {
  MOZ_COMPETITOR_DISPLAY_CAP,
  MOZ_METHOD_COMPETITORS,
  MOZ_METHOD_RANKING_COUNT,
  MOZ_METHOD_RANKING_LIST,
  MOZ_METHOD_TOP_PAGES,
  MOZ_ROW_COST,
} from "@/seo-uno/moz";
import { formatMozMetric, mozSourceLine } from "@/seo-uno/moz-display";
import {
  PullButton,
  SuggestionNote,
  type CachedView,
} from "@/seo-uno/moz-hub-widgets";
import {
  competitorsByRelevance,
  type MozCompetitorList,
  type MozRankingCount,
  type MozRankingKeywordList,
  type MozTopPageList,
} from "@/seo-uno/moz-overview-parse";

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

export function TopPagesPanel(props: {
  view: CachedView<{ topPages: MozTopPageList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Top pages</h2>
      <PullButton
        title="top pages"
        rows={MOZ_ROW_COST.topPages}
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
            method={MOZ_METHOD_TOP_PAGES}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          {view.topPages.rows.length === 0 ? (
            <Empty>No top pages in this Moz index yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">URL</th>
                    <th className="py-1 pr-3">Title</th>
                    <th className="py-1 pr-3">PA</th>
                    <th className="py-1 pr-3">Linking domains</th>
                    <th className="py-1 pr-3">External linking pages</th>
                    <th className="py-1 pr-3">Status</th>
                    <th className="py-1">Last crawled</th>
                  </tr>
                </thead>
                <tbody>
                  {view.topPages.rows.map((row, index) => (
                    <tr key={`${row.page ?? "page"}-${index}`}>
                      <td className="py-1 pr-3">{row.page ?? "—"}</td>
                      <td className="py-1 pr-3">{row.title ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.pageAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.linkingDomains)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.externalLinkingPages)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.httpCode)}
                      </td>
                      <td className="py-1">{row.lastCrawled ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={view.topPages.suggestion} />
        </>
      ) : (
        <Empty>No top pages yet. Click the button to pull up to 25 rows.</Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}

export function RankingPanel(props: {
  count: CachedView<{ count: MozRankingCount }> | null;
  keywords: CachedView<{ keywords: MozRankingKeywordList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  countError?: string;
  listError?: string;
  reservedRows: number;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const hasCache = Boolean(props.count && props.keywords);
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Ranking keywords</h2>
      <PullButton
        title="ranking keywords"
        rows={props.reservedRows}
        upTo
        hasCache={hasCache}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {props.count ? (
        <>
          <Source
            method={MOZ_METHOD_RANKING_COUNT}
            pulledAt={props.count.pulledAt}
            fromCache={props.count.fromCache}
            rowsCharged={props.count.rowsCharged}
          />
          <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="opacity-70">Keywords in Moz top 50</dt>
              <dd className="font-semibold">
                {formatMozMetric(props.count.count.total)}
              </dd>
            </div>
            <div>
              <dt className="opacity-70">Positions 1–3</dt>
              <dd className="font-semibold">
                {formatMozMetric(props.count.count.positions1to3)}
              </dd>
            </div>
            <div>
              <dt className="opacity-70">Positions 4–10</dt>
              <dd className="font-semibold">
                {formatMozMetric(props.count.count.positions4to10)}
              </dd>
            </div>
            <div>
              <dt className="opacity-70">Positions 11–20</dt>
              <dd className="font-semibold">
                {formatMozMetric(props.count.count.positions11to20)}
              </dd>
            </div>
            <div>
              <dt className="opacity-70">Positions 21–50</dt>
              <dd className="font-semibold">
                {formatMozMetric(props.count.count.positions21to50)}
              </dd>
            </div>
          </dl>
          <SuggestionNote suggestion={props.count.count.suggestion} />
        </>
      ) : null}
      {props.keywords ? (
        <>
          <Source
            method={MOZ_METHOD_RANKING_LIST}
            pulledAt={props.keywords.pulledAt}
            fromCache={props.keywords.fromCache}
            rowsCharged={props.keywords.rowsCharged}
          />
          {props.keywords.keywords.rows.length === 0 ? (
            <Empty>
              Moz has no top-50 keywords for this site in en-US yet.
            </Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Keyword</th>
                    <th className="py-1 pr-3">Position</th>
                    <th className="py-1 pr-3">Ranking page</th>
                    <th className="py-1 pr-3">Monthly volume</th>
                    <th className="py-1">Difficulty</th>
                  </tr>
                </thead>
                <tbody>
                  {props.keywords.keywords.rows.map((row, index) => (
                    <tr key={`${row.keyword ?? "kw"}-${index}`}>
                      <td className="py-1 pr-3">{row.keyword ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.rankPosition)}
                      </td>
                      <td className="py-1 pr-3">{row.rankingPage ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.volume)}
                      </td>
                      <td className="py-1">
                        {formatMozMetric(row.difficulty)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={props.keywords.keywords.suggestion} />
        </>
      ) : null}
      {!props.count && !props.keywords ? (
        <Empty>
          No ranking keywords yet. Click the button to pull the count (1 row)
          plus up to 25 keyword rows.
        </Empty>
      ) : null}
      <ErrorNote error={props.error} />
      <ErrorNote error={props.countError} />
      <ErrorNote error={props.listError} />
    </section>
  );
}

export function CompetitorsPanel(props: {
  view: CachedView<{ competitors: MozCompetitorList }> | null;
  connected: boolean;
  pending: boolean;
  waiting?: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const [showAll, setShowAll] = useState(false);
  const view = props.view;
  const ranked = view ? competitorsByRelevance(view.competitors.rows) : [];
  const visible =
    showAll || ranked.length <= MOZ_COMPETITOR_DISPLAY_CAP
      ? ranked
      : ranked.slice(0, MOZ_COMPETITOR_DISPLAY_CAP);
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Competitors</h2>
      <PullButton
        title="competitors"
        rows={MOZ_ROW_COST.competitors}
        upTo
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending || Boolean(props.waiting)}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {props.waiting ? (
        <Empty>
          Waiting for Moz to finish this job. Polling is free and does not add
          rows to the ledger.
        </Empty>
      ) : null}
      {view ? (
        <>
          <Source
            method={MOZ_METHOD_COMPETITORS}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          {ranked.length === 0 ? (
            <Empty>Moz did not return competitors for this site.</Empty>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="py-1 pr-3">Competitor</th>
                      <th className="py-1 pr-3">DA</th>
                      <th className="py-1 pr-3">Relevance</th>
                      <th className="py-1 pr-3">Keyword overlap</th>
                      <th className="py-1 pr-3">Proximity</th>
                      <th className="py-1 pr-3">Rivalry</th>
                      <th className="py-1">Shared keywords</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visible.map((row, index) => (
                      <tr key={`${row.domain ?? "comp"}-${index}`}>
                        <td className="py-1 pr-3">{row.domain ?? "—"}</td>
                        <td className="py-1 pr-3">
                          {formatMozMetric(row.domainAuthority)}
                        </td>
                        <td className="py-1 pr-3">
                          {formatMozMetric(row.relevance)}
                        </td>
                        <td className="py-1 pr-3">
                          {formatMozMetric(row.overlap)}
                        </td>
                        <td className="py-1 pr-3">
                          {formatMozMetric(row.proximity)}
                        </td>
                        <td className="py-1 pr-3">
                          {formatMozMetric(row.rivalry)}
                        </td>
                        <td className="py-1">
                          {row.keywords.length > 0
                            ? row.keywords.join(", ")
                            : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {ranked.length > MOZ_COMPETITOR_DISPLAY_CAP && !showAll ? (
                <button
                  type="button"
                  className="o-btn w-fit"
                  onClick={() => setShowAll(true)}
                >
                  Show all {ranked.length}
                </button>
              ) : null}
            </>
          )}
          <SuggestionNote suggestion={view.competitors.suggestion} />
        </>
      ) : props.waiting ? null : (
        <Empty>
          No competitors yet. Click the button to reserve up to 50 rows; Moz
          then charges twice the number returned.
        </Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}
