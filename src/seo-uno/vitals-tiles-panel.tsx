import { formatMozTimestamp } from "@/seo-uno/moz-display";
import type {
  TileTone,
  VitalTile,
  VitalsTilesView,
} from "@/seo-uno/vitals-tiles";

const TONE_CLASS: Record<TileTone, string> = {
  green: "border-emerald-400/50",
  yellow: "border-amber-400/50",
  red: "border-red-400/50",
  neutral: "border-white/20",
  unknown: "border-white/15",
  pending: "border-white/15",
};

function TileCard(props: { tile: VitalTile }) {
  const asOf = props.tile.asOf ? formatMozTimestamp(props.tile.asOf) : null;
  return (
    <article
      className={`o-panel flex flex-col gap-1 border p-3 ${TONE_CLASS[props.tile.tone]}`}
      data-tone={props.tile.tone}
    >
      <h3 className="text-xs font-medium uppercase tracking-wide opacity-70">
        {props.tile.label}
      </h3>
      <p className="text-base font-medium">{props.tile.value}</p>
      {props.tile.detail ? (
        <p className="text-sm opacity-70">{props.tile.detail}</p>
      ) : null}
      <p className="text-xs opacity-70">
        {props.tile.source}
        {asOf ? ` · As of: ${asOf}` : ""}
      </p>
    </article>
  );
}

export function VitalsTilesPanel(props: { tiles: VitalsTilesView }) {
  const tiles = [
    props.tiles.speed,
    props.tiles.search,
    props.tiles.strength,
    props.tiles.spam,
  ];
  return (
    <section className="o-panel o-thick flex flex-col gap-3 p-4">
      <h2 className="text-base font-medium">At a glance</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {tiles.map((tile) => (
          <TileCard key={tile.id} tile={tile} />
        ))}
      </div>
    </section>
  );
}
