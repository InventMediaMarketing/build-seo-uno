import {
  MOZ_METHOD_LINKS,
  MOZ_METHOD_LINKING_DOMAINS,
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
  MozLinkList,
  MozLinkingDomainList,
} from "@/seo-uno/moz-backlinks-parse";

function Badge({ label }: { label: string }) {
  return (
    <span className="rounded bg-black/10 px-1.5 py-0.5 text-xs dark:bg-white/10">
      {label}
    </span>
  );
}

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

export function LinkingDomainsPanel(props: {
  view: CachedView<{ linkingDomains: MozLinkingDomainList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Linking domains</h2>
      <PullButton
        title="linking domains"
        rows={MOZ_ROW_COST.linkingDomains}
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
            method={MOZ_METHOD_LINKING_DOMAINS}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          {view.linkingDomains.rows.length === 0 ? (
            <Empty>No external linking domains in this Moz index yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Root domain</th>
                    <th className="py-1 pr-3">Title</th>
                    <th className="py-1 pr-3">Domain Authority</th>
                    <th className="py-1 pr-3">Spam score</th>
                    <th className="py-1 pr-3">Link propensity</th>
                    <th className="py-1 pr-3">Targeted pages</th>
                    <th className="py-1 pr-3">Targeted nofollow pages</th>
                    <th className="py-1">Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {view.linkingDomains.rows.map((row, index) => (
                    <tr key={`${row.rootDomain ?? "domain"}-${index}`}>
                      <td className="py-1 pr-3">{row.rootDomain ?? "—"}</td>
                      <td className="py-1 pr-3">{row.title ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.domainAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozSpamScore(row.spamScore)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.linkPropensity)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.targetedPages)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.targetedNofollowPages)}
                      </td>
                      <td className="py-1">
                        <span className="flex flex-wrap gap-1">
                          {row.targetedRedirectPages &&
                          row.targetedRedirectPages > 0 ? (
                            <Badge
                              label={`Redirect pages: ${row.targetedRedirectPages}`}
                            />
                          ) : null}
                          {row.targetedDeletedPages &&
                          row.targetedDeletedPages > 0 ? (
                            <Badge
                              label={`Deleted pages: ${row.targetedDeletedPages}`}
                            />
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={view.linkingDomains.suggestion} />
        </>
      ) : (
        <Empty>
          No linking domains yet. Click the button to pull up to 25 rows.
        </Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}

export function LinksPanel(props: {
  view: CachedView<{ links: MozLinkList }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  const showDisappeared = Boolean(
    view?.links.rows.some((row) => row.dateDisappeared),
  );
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Link list</h2>
      <PullButton
        title="link list"
        rows={MOZ_ROW_COST.links}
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
            method={MOZ_METHOD_LINKS}
            pulledAt={view.pulledAt}
            fromCache={view.fromCache}
            rowsCharged={view.rowsCharged}
          />
          {view.links.rows.length === 0 ? (
            <Empty>No external linking domains in this Moz index yet.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr>
                    <th className="py-1 pr-3">Source page</th>
                    <th className="py-1 pr-3">Source domain</th>
                    <th className="py-1 pr-3">Title</th>
                    <th className="py-1 pr-3">Domain Authority</th>
                    <th className="py-1 pr-3">Page Authority</th>
                    <th className="py-1 pr-3">Spam score</th>
                    <th className="py-1 pr-3">Anchor</th>
                    <th className="py-1 pr-3">Target page</th>
                    <th className="py-1 pr-3">First seen</th>
                    <th className="py-1 pr-3">Last seen</th>
                    {showDisappeared ? (
                      <th className="py-1 pr-3">Date disappeared</th>
                    ) : null}
                    <th className="py-1 pr-3">Nofollow</th>
                    <th className="py-1">Flags</th>
                  </tr>
                </thead>
                <tbody>
                  {view.links.rows.map((row, index) => (
                    <tr key={`${row.sourcePage ?? "link"}-${index}`}>
                      <td className="py-1 pr-3">{row.sourcePage ?? "—"}</td>
                      <td className="py-1 pr-3">{row.sourceDomain ?? "—"}</td>
                      <td className="py-1 pr-3">{row.sourceTitle ?? "—"}</td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.domainAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozMetric(row.pageAuthority)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozSpamScore(row.spamScore)}
                      </td>
                      <td className="py-1 pr-3">
                        {formatMozAnchorText(row.anchorText)}
                      </td>
                      <td className="py-1 pr-3">{row.targetPage ?? "—"}</td>
                      <td className="py-1 pr-3">{row.dateFirstSeen ?? "—"}</td>
                      <td className="py-1 pr-3">{row.dateLastSeen ?? "—"}</td>
                      {showDisappeared ? (
                        <td className="py-1 pr-3">
                          {row.dateDisappeared ?? "—"}
                        </td>
                      ) : null}
                      <td className="py-1 pr-3">
                        {row.nofollow === null
                          ? "—"
                          : row.nofollow
                            ? "Yes"
                            : "No"}
                      </td>
                      <td className="py-1">
                        <span className="flex flex-wrap gap-1">
                          {row.redirect ? <Badge label="Redirect" /> : null}
                          {row.relCanonical ? (
                            <Badge label="Rel canonical" />
                          ) : null}
                          {row.viaRedirect ? (
                            <Badge label="Via redirect" />
                          ) : null}
                          {row.viaRelCanonical ? (
                            <Badge label="Via rel canonical" />
                          ) : null}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <SuggestionNote suggestion={view.links.suggestion} />
        </>
      ) : (
        <Empty>No link list yet. Click the button to pull up to 25 rows.</Empty>
      )}
      <ErrorNote error={props.error} />
    </section>
  );
}
