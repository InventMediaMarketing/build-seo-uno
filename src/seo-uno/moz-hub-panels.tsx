import { useState } from "react";
import {
  MOZ_METHOD_BRAND_AUTHORITY,
  MOZ_METHOD_DISTRIBUTIONS,
  MOZ_METHOD_HISTORIES,
  MOZ_ROW_COST,
} from "@/seo-uno/moz";
import {
  MOZ_NOT_ENOUGH_DATA,
  formatMozMetric,
  mozSourceLine,
} from "@/seo-uno/moz-display";
import {
  BarChart,
  HistoryChart,
  PullButton,
  SuggestionNote,
  type CachedView,
} from "@/seo-uno/moz-hub-widgets";
import type {
  MozBrandAuthority,
  MozDistributions,
  MozHistories,
} from "@/seo-uno/moz-parse";

export function DistributionsPanel(props: {
  view: CachedView<{ distributions: MozDistributions }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const [nofollow, setNofollow] = useState(false);
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Link quality mix</h2>
      <PullButton
        title="link quality mix"
        rows={MOZ_ROW_COST.distributions}
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <p className="text-xs opacity-70">
            {mozSourceLine({
              method: MOZ_METHOD_DISTRIBUTIONS,
              pulledAt: view.pulledAt,
              fromCache: view.fromCache,
              rowsCharged: view.rowsCharged,
            })}
          </p>
          {view.distributions.series.length === 0 ? (
            <p className="text-sm opacity-70">
              Moz returned no domain-scope distribution series.
            </p>
          ) : (
            view.distributions.series.map((series) => (
              <div key={series.field} className="flex flex-col gap-1">
                <h3 className="text-sm font-medium">{series.label}</h3>
                <BarChart measure={series.measure} values={series.values} />
              </div>
            ))
          )}
          {view.distributions.nofollowSeries.length > 0 ? (
            <div>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={nofollow}
                  onChange={(event) => setNofollow(event.target.checked)}
                />
                Show nofollow split (already in this 1-row payload)
              </label>
              {nofollow
                ? view.distributions.nofollowSeries.map((series) => (
                    <div
                      key={series.field}
                      className="mt-2 flex flex-col gap-1"
                    >
                      <h3 className="text-sm font-medium">{series.label}</h3>
                      <BarChart
                        measure={series.measure}
                        values={series.values}
                      />
                    </div>
                  ))
                : null}
            </div>
          ) : null}
          <SuggestionNote suggestion={view.distributions.suggestion} />
        </>
      ) : (
        <p className="text-sm opacity-70">
          No link-quality mix yet. Click the button to pull 1 row.
        </p>
      )}
      {props.error ? (
        <div className="o-notice" role="alert">
          <span>{props.error}</span>
        </div>
      ) : null}
    </section>
  );
}

export function HistoryPanel(props: {
  view: CachedView<{ histories: MozHistories }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Metric history</h2>
      <PullButton
        title="metric history"
        rows={MOZ_ROW_COST.history}
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <p className="text-xs opacity-70">
            {mozSourceLine({
              method: MOZ_METHOD_HISTORIES,
              pulledAt: view.pulledAt,
              fromCache: view.fromCache,
              rowsCharged: view.rowsCharged,
            })}
          </p>
          {view.histories.series.map((series) => (
            <div key={series.metricName} className="flex flex-col gap-1">
              <h3 className="text-sm font-medium">{series.label}</h3>
              <HistoryChart points={series.points} label={series.label} />
            </div>
          ))}
          <SuggestionNote suggestion={view.histories.suggestion} />
        </>
      ) : (
        <p className="text-sm opacity-70">
          No metric history yet. Click the button to pull up to 4 rows (one per
          monthly series requested).
        </p>
      )}
      {props.error ? (
        <div className="o-notice" role="alert">
          <span>{props.error}</span>
        </div>
      ) : null}
    </section>
  );
}

export function BrandPanel(props: {
  view: CachedView<{ brand: MozBrandAuthority }> | null;
  connected: boolean;
  pending: boolean;
  error?: string;
  onPull: () => void;
  onRefresh: () => void;
}) {
  const view = props.view;
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">Brand Authority</h2>
      <PullButton
        title="Brand Authority"
        rows={MOZ_ROW_COST.brandAuthority}
        hasCache={Boolean(view)}
        disabled={!props.connected}
        pending={props.pending}
        onPull={props.onPull}
        onRefresh={props.onRefresh}
      />
      {view ? (
        <>
          <p className="text-xs opacity-70">
            {mozSourceLine({
              method: MOZ_METHOD_BRAND_AUTHORITY,
              pulledAt: view.pulledAt,
              fromCache: view.fromCache,
              rowsCharged: view.rowsCharged,
            })}
          </p>
          <p className="text-lg font-semibold">
            {view.brand.brandAuthorityScore === null
              ? MOZ_NOT_ENOUGH_DATA
              : formatMozMetric(view.brand.brandAuthorityScore)}
          </p>
        </>
      ) : (
        <p className="text-sm opacity-70">
          No Brand Authority yet. Click the button to pull 1 row.
        </p>
      )}
      {props.error ? (
        <div className="o-notice" role="alert">
          <span>{props.error}</span>
        </div>
      ) : null}
    </section>
  );
}
