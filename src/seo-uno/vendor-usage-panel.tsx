import { formatMozTimestamp } from "@/seo-uno/moz-display";
import {
  formatUsageAmount,
  usagePercent,
  vendorUsageAsOfLine,
  vendorUsageSummary,
  type VendorUsageMeter,
  type VendorUsageView,
} from "@/seo-uno/vendor-usage";

function MeterBar(props: { meter: VendorUsageMeter; label: string }) {
  const percent = usagePercent(props.meter.used, props.meter.cap);
  const summary = vendorUsageSummary(props.meter);
  return (
    <div
      role="meter"
      aria-label={props.label}
      aria-valuemin={0}
      aria-valuemax={props.meter.cap ?? undefined}
      aria-valuenow={props.meter.used ?? undefined}
      aria-valuetext={summary}
      className="h-2 w-full overflow-hidden rounded bg-white/10"
    >
      {percent === null ? null : (
        <div
          className="h-full rounded bg-current"
          style={{ width: `${percent}%` }}
        />
      )}
    </div>
  );
}

function GaugeCard(props: {
  title: string;
  meter: VendorUsageMeter;
  extra?: string | null;
}) {
  const unknownMessage = !props.meter.storeAvailable
    ? "Usage is unknown; the in-app store is not available."
    : props.meter.used === null
      ? "Usage is unknown; nothing is recorded for this period."
      : null;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-medium">{props.title}</h3>
        <p className="text-xs opacity-70">{props.meter.periodLabel}</p>
      </div>
      <MeterBar meter={props.meter} label={props.title} />
      <p className="text-sm">{vendorUsageSummary(props.meter)}</p>
      {unknownMessage ? (
        <p className="text-sm opacity-70">{unknownMessage}</p>
      ) : null}
      {props.extra ? <p className="text-sm opacity-70">{props.extra}</p> : null}
      <p className="text-xs opacity-70">
        {vendorUsageAsOfLine({
          ...props.meter,
          asOf: props.meter.asOf ? formatMozTimestamp(props.meter.asOf) : null,
        })}
      </p>
    </div>
  );
}

export function VendorUsagePanel(props: { usage: VendorUsageView }) {
  const vendor = props.usage.moz.vendorQuota;
  const vendorLine =
    vendor && (vendor.used !== null || vendor.allotted !== null)
      ? `Last stored Moz figure: ${formatUsageAmount(vendor.used, "rows")} used / ${formatUsageAmount(vendor.allotted, "rows")} allotted (${formatUsageAmount(vendor.remaining, "rows")} left)${vendor.asOf ? ` · As of ${formatMozTimestamp(vendor.asOf)}` : ""}.`
      : null;
  return (
    <section className="o-panel o-thick flex flex-col gap-4 p-4">
      <h2 className="text-base font-medium">Usage</h2>
      <p className="text-xs opacity-70">
        These figures come from what the app already stored. They are not
        refreshed from Moz, SerpApi, or DataForSEO when this page loads.
      </p>
      <GaugeCard title="Moz rows" meter={props.usage.moz} extra={vendorLine} />
      <GaugeCard title="SerpApi searches" meter={props.usage.serpapi} />
      <GaugeCard title="DataForSEO spend" meter={props.usage.dataforseo} />
    </section>
  );
}
