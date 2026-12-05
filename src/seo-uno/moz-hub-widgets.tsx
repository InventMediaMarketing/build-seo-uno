import {
  distributionBucketLabel,
  mozPullButtonLabel,
} from "@/seo-uno/moz-display";
import type { MozHistoryPoint, MozSiteSuggestion } from "@/seo-uno/moz-parse";

export type CachedView<T> = {
  fromCache: boolean;
  pulledAt: string;
  rowsCharged: number;
} & T;

export function SuggestionNote({
  suggestion,
}: {
  suggestion: MozSiteSuggestion;
}) {
  if (!suggestion) return null;
  return (
    <p className="text-sm opacity-70">
      Moz suggests querying {suggestion.query}
      {suggestion.reason ? ` because ${suggestion.reason}` : ""}.
    </p>
  );
}

export function MetricDl({
  items,
}: {
  items: Array<{ label: string; value: string }>;
}) {
  return (
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="opacity-70">{item.label}</dt>
          <dd className="font-semibold">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function BarChart({
  measure,
  values,
}: {
  measure: "domain_authority" | "spam_score" | "root_domains";
  values: Array<number | null>;
}) {
  const numeric = values.map((value) => (value === null ? 0 : value));
  const max = Math.max(...numeric, 0);
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {values.map((value, index) => {
        const width =
          max > 0 && value !== null ? Math.max(2, (value / max) * 100) : 0;
        return (
          <li key={`${measure}-${index}`} className="flex items-center gap-2">
            <span className="w-28 shrink-0 opacity-70">
              {distributionBucketLabel(measure, index)}
            </span>
            <span className="h-2 flex-1 rounded bg-black/20 dark:bg-white/10">
              <span
                className="block h-2 rounded bg-sky-500"
                style={{ width: `${width}%` }}
              />
            </span>
            <span className="w-12 text-right">
              {value === null ? "—" : String(value)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function HistoryChart({
  points,
  label,
}: {
  points: MozHistoryPoint[];
  label: string;
}) {
  if (points.length === 0) {
    return (
      <p className="text-sm opacity-70">
        Moz did not return a {label} monthly series.
      </p>
    );
  }
  const width = 320;
  const height = 80;
  const pad = 8;
  const values = points.map((point) => point.value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = points.map((point, index) => {
    const x =
      points.length === 1
        ? width / 2
        : pad + (index / (points.length - 1)) * (width - pad * 2);
    const y = height - pad - ((point.value - min) / span) * (height - pad * 2);
    return { date: point.date, x, y, value: point.value };
  });
  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full max-w-md"
        role="img"
        aria-label={`${label} monthly history`}
      >
        <polyline
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          points={coords.map((c) => `${c.x},${c.y}`).join(" ")}
        />
        {coords.map((c) => (
          <circle key={c.date} cx={c.x} cy={c.y} r="2.5" fill="currentColor" />
        ))}
      </svg>
      <ol className="mt-1 flex flex-wrap gap-x-3 text-xs opacity-70">
        {coords.map((c) => (
          <li key={c.date}>
            {c.date}: {c.value}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PullButton({
  title,
  rows,
  hasCache,
  disabled,
  pending,
  onPull,
  onRefresh,
  upTo = false,
}: {
  title: string;
  rows: number;
  hasCache: boolean;
  disabled: boolean;
  pending: boolean;
  onPull: () => void;
  onRefresh: () => void;
  upTo?: boolean;
}) {
  if (hasCache) {
    return (
      <button
        type="button"
        className="o-btn w-fit"
        disabled={disabled || pending}
        onClick={onRefresh}
      >
        {pending
          ? "Refreshing…"
          : mozPullButtonLabel({ title, rows, hasCache, refresh: true, upTo })}
      </button>
    );
  }
  return (
    <button
      type="button"
      className="o-btn o-btn-primary w-fit"
      disabled={disabled || pending}
      onClick={onPull}
    >
      {pending
        ? "Pulling…"
        : mozPullButtonLabel({ title, rows, hasCache, refresh: false, upTo })}
    </button>
  );
}
