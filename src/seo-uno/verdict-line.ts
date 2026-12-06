/**
 * One-sentence project verdict from already-stored search and speed
 * fields. Missing feeds are left out. Nothing is invented, and a first
 * snapshot never invents a comparison with last week.
 */

export type VerdictSerpInput = {
  query: string;
  location?: string;
  siteOnSerp: boolean;
  organicPosition: number | null;
  aiOverviewPresent: boolean;
  featuresAboveCount: number;
  pulledAt: string;
  source: string;
  provider: string;
};

export type VerdictSpeedInput = {
  mobileLcpSeconds: number | null;
  pulledAt: string;
  source: string;
  provider: string;
};

export type GoogleConnectionStatus = {
  connected: boolean;
  label: string | null;
};

export type VerdictLine = {
  sentence: string;
  thin: boolean;
  firstCheckNote: string | null;
  thinNote: string | null;
  connectionNotes: string[];
  sourceLine: string;
  asOf: string | null;
  serp: VerdictSerpInput | null;
  speed: VerdictSpeedInput | null;
};

export const VERDICT_FIRST_CHECK_NOTE =
  "First check — comparisons start next time.";

export const VERDICT_EMPTY =
  "There's no stored search or speed result to build a verdict from yet.";

export const VERDICT_THIN_NOTE =
  "Limited data — only one stored feed contributes.";

export function verdictThinNote(thin: boolean): string | null {
  return thin ? VERDICT_THIN_NOTE : null;
}

export function googleConnectionNotes(input: {
  gsc?: GoogleConnectionStatus | null;
  ga4?: GoogleConnectionStatus | null;
}): string[] {
  const notes: string[] = [];
  if (input.gsc?.connected) {
    notes.push(
      input.gsc.label
        ? `Search Console is connected for ${input.gsc.label}; no stored performance figures yet.`
        : "Search Console is connected; no stored performance figures yet.",
    );
  }
  if (input.ga4?.connected) {
    notes.push(
      input.ga4.label
        ? `Analytics is connected to ${input.ga4.label}; no stored performance figures yet.`
        : "Analytics is connected; no stored performance figures yet.",
    );
  }
  return notes;
}

export function hostFromUrl(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return normalizeHost(url.hostname);
  } catch {
    return null;
  }
}

export function normalizeHost(host: string): string {
  return host
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
}

export function hostsMatch(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (!left || !right) return false;
  return normalizeHost(left) === normalizeHost(right);
}

/** Round lab LCP milliseconds to a readable number of seconds. */
export function lcpSecondsFromMs(ms: number | null): number | null {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return null;
  return Math.round((ms / 1000) * 10) / 10;
}

export function formatLcpSeconds(seconds: number): string {
  const text = Number.isInteger(seconds) ? String(seconds) : seconds.toFixed(1);
  return `${text} ${seconds === 1 ? "second" : "seconds"}`;
}

/** Features that typically sit above organic results. PAA is not counted unless an on-page order is stored. */
export const CROWDING_FEATURES = [
  "ai_overview",
  "featured_snippet",
  "local_pack",
] as const;

function isCrowdingFeature(feature: string | undefined): boolean {
  return CROWDING_FEATURES.some((name) => name === feature);
}

export function crowdingLabel(count: number): "clean" | "crowded" | "buried" {
  if (count <= 0) return "clean";
  if (count === 1) return "crowded";
  return "buried";
}

export function serpFromStoredRows(input: {
  query: string;
  location?: string;
  siteHost: string;
  rows: Array<{
    kind: string;
    feature?: string;
    position?: number | null;
    link?: string | null;
    displayedLink?: string | null;
  }>;
  pulledAt: string;
  source: string;
  provider: string;
}): VerdictSerpInput {
  const siteHost = normalizeHost(input.siteHost);
  let organicPosition: number | null = null;
  let siteOnSerp = false;
  let aiOverviewPresent = false;
  let featuresAboveCount = 0;
  for (const row of input.rows) {
    if (row.kind === "feature" && isCrowdingFeature(row.feature)) {
      featuresAboveCount += 1;
      if (row.feature === "ai_overview") aiOverviewPresent = true;
    }
    if (row.kind !== "organic") continue;
    const host =
      hostFromUrl(row.link) ?? hostFromUrl(row.displayedLink ?? null);
    if (!hostsMatch(host, siteHost)) continue;
    siteOnSerp = true;
    if (typeof row.position === "number" && Number.isFinite(row.position)) {
      if (organicPosition === null || row.position < organicPosition) {
        organicPosition = row.position;
      }
    }
  }
  return {
    query: input.query,
    location: input.location,
    siteOnSerp,
    organicPosition,
    aiOverviewPresent,
    featuresAboveCount,
    pulledAt: input.pulledAt,
    source: input.source,
    provider: input.provider,
  };
}

function serpClause(serp: VerdictSerpInput): string | null {
  const query = serp.query.trim();
  if (!query) return null;
  if (!serp.siteOnSerp) {
    return `A stored search for "${query}" does not show this site in the organic results`;
  }
  if (serp.organicPosition === null) {
    return `This site appears in a stored search for "${query}," but the organic position is unknown`;
  }
  const rank = `You're #${serp.organicPosition} organic for "${query}"`;
  if (serp.aiOverviewPresent) {
    return `You're #${serp.organicPosition} organic for "${query}," and Google also shows an AI Overview for this search`;
  }
  return rank;
}

function speedClause(speed: VerdictSpeedInput): string | null {
  if (speed.mobileLcpSeconds === null) return null;
  const time = formatLcpSeconds(speed.mobileLcpSeconds);
  if (speed.mobileLcpSeconds > 4) {
    return `mobile load is a problem at ${time}`;
  }
  if (speed.mobileLcpSeconds > 2.5) {
    return `mobile load is a bit slow at ${time}`;
  }
  return `mobile load is ${time}`;
}

function joinClauses(clauses: string[]): string {
  if (clauses.length === 0) return VERDICT_EMPTY;
  if (clauses.length === 1) {
    const text = clauses[0] ?? VERDICT_EMPTY;
    return text.endsWith(".") ? text : `${text}.`;
  }
  const lead = clauses.slice(0, -1).join("; ");
  const last = clauses[clauses.length - 1];
  const sentence = `${lead}, and ${last}`;
  return sentence.endsWith(".") ? sentence : `${sentence}.`;
}

export function buildVerdictLine(input: {
  serp: VerdictSerpInput | null;
  speed: VerdictSpeedInput | null;
  gsc?: GoogleConnectionStatus | null;
  ga4?: GoogleConnectionStatus | null;
}): VerdictLine {
  const clauses = [
    input.serp ? serpClause(input.serp) : null,
    input.speed ? speedClause(input.speed) : null,
  ].filter((part): part is string => Boolean(part));
  const thin = clauses.length === 1;
  const sentence = joinClauses(clauses);
  const sources: string[] = [];
  const stamps: string[] = [];
  if (input.serp) {
    sources.push(`${input.serp.source} (${input.serp.provider})`);
    stamps.push(input.serp.pulledAt);
  }
  if (input.speed && speedClause(input.speed)) {
    sources.push(`${input.speed.source} (${input.speed.provider})`);
    stamps.push(input.speed.pulledAt);
  }
  const asOf =
    stamps.length === 0
      ? null
      : stamps.reduce((latest, stamp) =>
          Date.parse(stamp) > Date.parse(latest) ? stamp : latest,
        );
  const sourceLine =
    sources.length === 0 ? "Source: none yet" : `Source: ${sources.join("; ")}`;
  return {
    sentence,
    thin,
    firstCheckNote: clauses.length > 0 ? VERDICT_FIRST_CHECK_NOTE : null,
    thinNote: verdictThinNote(thin),
    connectionNotes: googleConnectionNotes({
      gsc: input.gsc,
      ga4: input.ga4,
    }),
    sourceLine,
    asOf,
    serp: input.serp,
    speed: input.speed,
  };
}
