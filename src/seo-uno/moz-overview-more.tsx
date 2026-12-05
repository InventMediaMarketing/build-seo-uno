import { MOZ_METHOD_INTERSECT } from "@/seo-uno/moz";
import {
  formatMozMetric,
  formatMozSpamScore,
  mozSourceLine,
} from "@/seo-uno/moz-display";
import {
  PullButton,
  SuggestionNote,
  type CachedView,
} from "@/seo-uno/moz-hub-widgets";
import type { MozIntersectList } from "@/seo-uno/moz-overview-parse";

function Empty({ children }: { children: string }) {
  return <p className="text-sm opacity-70">{children}</p>;
}

export function IntersectPanel(props: {
  view: CachedView<{ intersect: MozIntersectList }> | null;
  connected: boolean;
  pending: boolean;
  hasCompetitors: boolean;
  reservedRows: number;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  const canPull = props.connected && props.hasCompetitors;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Link gap</h2>
      <PullButton
        title="link gap"
        rows={props.reservedRows}
        upTo
        hasCache={Boolean(view)}
        disabled={!canPull}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <p className="text-xs opacity-70">
            {mozSourceLine({
              method: MOZ_METHOD_INTERSECT,
              pulledAt: view.pulledAt,
              fromCache: view.fromCache,
              rowsCharged: view.rowsCharged,
            })}
          </p>
          {view.intersect.rows.length === 0 ? (
            <Empty>No link-gap domains at this limit.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Domain</th>
                    <th className="py-1 pr-3">Title</th>
                    <th className="py-1 pr-3">DA</th>
                    <th className="py-1 pr-3">Spam</th>
                    <th className="py-1 pr-3">Links to</th>
                    <th className="py-1">Example source page</th>
                  </tr>
                </thead>
                <tbody>
                  {view.intersect.rows.map((row, index) => (
                    <tr key={`${row.domain ?? row.page ?? "gap"}-${index}`}>
                      <td className="py-1 pr-3">{row.domain ?? "—"}</td>
                      <td className="py-1 pr-3">{row.title ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.domainAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozSpamScore(row.spamScore)}
                      </td>
                      <td className="py-1 pr-3">
                        {row.linksTo.length > 0 ? row.linksTo.join(", ") : "—"}
                      </td>
                      <td className="py-1">
                        {row.exampleSourcePage ?? "—"}
                        {row.matchingSourcePageCount &&
                        row.matchingSourcePageCount > 1
                          ? ` (+${row.matchingSourcePageCount - 1} more)`
                          : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={view.intersect.suggestion} />
        </>
      ) : (
        <Empty>
          {props.hasCompetitors
            ? "No link-gap data yet. Click the button to pull domains that link to top competitors but not this site."
            : "Need competitors before a link-gap pull."}
        </Empty>
      )}
      {props.error ? (
        <div className="o-notice" role="alert">
          <span>{props.error}</span>
        </div>
      ) : null}
    </section>
  );
}
