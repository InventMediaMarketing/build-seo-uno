import {
  MOZ_METHOD_ANCHORS,
  MOZ_METHOD_GAINED,
  MOZ_METHOD_LOST,
  MOZ_ROW_COST,
} from "@/seo-uno/moz";
import {
  formatMozAnchorText,
  formatMozMetric,
  formatMozSpamScore,
  mozSourceLine,
} from "@/seo-uno/moz-display";
import {
  PullButton,
  SuggestionNote,
  type CachedView,
} from "@/seo-uno/moz-hub-widgets";
import type {
  MozAnchorList,
  MozGainedList,
  MozLostList,
} from "@/seo-uno/moz-backlinks-parse";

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

export function AnchorsPanel(props: {
  view: CachedView<{ anchors: MozAnchorList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Anchor text</h2>
      <PullButton
        title="anchor text"
        rows={MOZ_ROW_COST.anchors}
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
            method={MOZ_METHOD_ANCHORS}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          {view.anchors.rows.length === 0 ? (
            <Empty>No anchor text in this Moz index yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Anchor text</th>
                    <th className="py-1 pr-3">External root domains</th>
                    <th className="py-1">External pages</th>
                  </tr>
                </thead>
                <tbody>
                  {view.anchors.rows.map((row, index) => (
                    <tr key={`${row.text ?? "anchor"}-${index}`}>
                      <td className="py-1 pr-3">
                        {formatMozAnchorText(row.text)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.externalRootDomains)}
                      </td>
                      <td className="py-1">
                        {formatMozMetric(row.externalPages)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={view.anchors.suggestion} />
        </>
      ) : (
        <Empty>
          No anchor text yet. Click the button to pull up to 25 rows.
        </Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}

export function GainedLostPanel(props: {
  gained: CachedView<{ gained: MozGainedList }> | null;
  lost: CachedView<{ lost: MozLostList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  gainedError?: string;
  lostError?: string;
  reservedRows: number;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const hasCache = Boolean(props.gained && props.lost);
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Recently gained/lost</h2>
      <PullButton
        title="recently gained/lost"
        rows={props.reservedRows}
        upTo
        hasCache={hasCache}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {props.gained ? (
        <>
          <h3 className="text-sm font-medium">Gained</h3>
          <Source
            method={MOZ_METHOD_GAINED}
            pulledAt={props.gained.pulledAt}
            fromCache={props.gained.fromCache}
            rowsCharged={props.gained.rowsCharged}
          />
          {props.gained.gained.rows.length === 0 ? (
            <Empty>No linking domains gained/lost in this window.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Domain</th>
                    <th className="py-1 pr-3">Title</th>
                    <th className="py-1 pr-3">Domain Authority</th>
                    <th className="py-1 pr-3">Spam score</th>
                    <th className="py-1 pr-3">Targeted pages</th>
                    <th className="py-1">Date gained</th>
                  </tr>
                </thead>
                <tbody>
                  {props.gained.gained.rows.map((row, index) => (
                    <tr key={`${row.rootDomain ?? "gained"}-${index}`}>
                      <td className="py-1 pr-3">{row.rootDomain ?? "—"}</td>
                      <td className="py-1 pr-3">{row.title ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.domainAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozSpamScore(row.spamScore)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.targetedPages)}
                      </td>
                      <td className="py-1">{row.dateGained ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={props.gained.gained.suggestion} />
        </>
      ) : null}
      {props.lost ? (
        <>
          <h3 className="text-sm font-medium">Lost</h3>
          <Source
            method={MOZ_METHOD_LOST}
            pulledAt={props.lost.pulledAt}
            fromCache={props.lost.fromCache}
            rowsCharged={props.lost.rowsCharged}
          />
          {props.lost.lost.rows.length === 0 ? (
            <Empty>No linking domains gained/lost in this window.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Domain</th>
                    <th className="py-1 pr-3">Title</th>
                    <th className="py-1 pr-3">Domain Authority</th>
                    <th className="py-1 pr-3">Spam score</th>
                    <th className="py-1 pr-3">Targeted pages</th>
                    <th className="py-1">Date lost</th>
                  </tr>
                </thead>
                <tbody>
                  {props.lost.lost.rows.map((row, index) => (
                    <tr key={`${row.rootDomain ?? "lost"}-${index}`}>
                      <td className="py-1 pr-3">{row.rootDomain ?? "—"}</td>
                      <td className="py-1 pr-3">{row.title ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.domainAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozSpamScore(row.spamScore)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.targetedPages)}
                      </td>
                      <td className="py-1">{row.dateLost ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={props.lost.lost.suggestion} />
        </>
      ) : null}
      {!props.gained && !props.lost ? (
        <Empty>
          No recently gained or lost linking domains yet. Click the button to
          pull up to 50 rows.
        </Empty>
      ) : null}
      <ErrorNote error={props.error} />
      <ErrorNote error={props.gainedError} />
      <ErrorNote error={props.lostError} />
    </section>
  );
}
