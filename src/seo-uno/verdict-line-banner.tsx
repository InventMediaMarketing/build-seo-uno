import { formatMozTimestamp } from "@/seo-uno/moz-display";
import type { VerdictLine } from "@/seo-uno/verdict-line";

export function VerdictLineBanner(props: { verdict: VerdictLine }) {
  const asOf = props.verdict.asOf
    ? formatMozTimestamp(props.verdict.asOf)
    : null;
  return (
    <section className="o-panel o-thick flex flex-col gap-2 p-4">
      <h2 className="text-base font-medium">Verdict</h2>
      <p className="text-base">{props.verdict.sentence}</p>
      {props.verdict.firstCheckNote ? (
        <p className="text-sm opacity-70">{props.verdict.firstCheckNote}</p>
      ) : null}
      {props.verdict.thinNote ? (
        <p className="text-sm opacity-70">{props.verdict.thinNote}</p>
      ) : null}
      {props.verdict.connectionNotes.map((note) => (
        <p key={note} className="text-sm opacity-70">
          {note}
        </p>
      ))}
      <p className="text-xs opacity-70">
        {props.verdict.sourceLine}
        {asOf ? ` · As of: ${asOf}` : ""}
      </p>
    </section>
  );
}
