/**
 * Four project overview tiles from already-stored search, speed, and Moz
 * fields. Missing feeds stay unknown or pending. Nothing is invented.
 */
import { formatMozMetric, formatMozSpamScore } from "@/seo-uno/moz-display";
import {
  crowdingLabel,
  formatLcpSeconds,
  type VerdictSerpInput,
  type VerdictSpeedInput,
} from "@/seo-uno/verdict-line";

export type TileTone =
  | "green"
  | "yellow"
  | "red"
  | "neutral"
  | "unknown"
  | "pending";

export type VitalTile = {
  id: "speed" | "search" | "strength" | "spam";
  label: string;
  value: string;
  detail: string | null;
  tone: TileTone;
  source: string;
  asOf: string | null;
};

export type VitalsTilesView = {
  speed: VitalTile;
  search: VitalTile;
  strength: VitalTile;
  spam: VitalTile;
};

export type StoredMozSiteInput = {
  domainAuthority: number | null;
  spamScore: number | null;
  pulledAt: string;
  source: string;
  provider: string;
};

export const VITALS_PENDING_MOZ = "Pending first Moz pull";
export const VITALS_SPEED_UNKNOWN = "PageSpeed is not stored in the app yet.";

export function lcpTone(seconds: number): TileTone {
  if (seconds <= 2.5) return "green";
  if (seconds <= 4) return "yellow";
  return "red";
}

export function organicRankTone(position: number): TileTone {
  if (position >= 1 && position <= 3) return "green";
  if (position <= 10) return "yellow";
  return "red";
}

export function spamTone(score: number): TileTone {
  if (score < 0) return "unknown";
  if (score <= 10) return "green";
  if (score <= 30) return "yellow";
  return "red";
}

export function searchAppearanceTone(input: {
  siteOnSerp: boolean;
  organicPosition: number | null;
  featuresAboveCount: number;
}): TileTone {
  const crowding = crowdingLabel(input.featuresAboveCount);
  if (crowding === "buried") return "red";
  if (!input.siteOnSerp || input.organicPosition === null) return "unknown";
  const rank = organicRankTone(input.organicPosition);
  if (crowding === "crowded" && rank === "green") return "yellow";
  return rank;
}

function searchValue(serp: VerdictSerpInput): {
  value: string;
  detail: string;
} {
  const crowding = crowdingLabel(serp.featuresAboveCount);
  const crowdDetail =
    crowding === "clean"
      ? "The stored search looks clean above the organic results."
      : crowding === "crowded"
        ? "Crowded by one feature that typically sits above organic results."
        : "Buried by two or more features that typically sit above organic results.";
  if (!serp.siteOnSerp) {
    return {
      value: "Not in the stored organic results",
      detail: crowdDetail,
    };
  }
  if (serp.organicPosition === null) {
    return { value: "Organic position unknown", detail: crowdDetail };
  }
  const rank = `#${serp.organicPosition}`;
  if (crowding === "clean") return { value: rank, detail: crowdDetail };
  if (crowding === "crowded" && serp.aiOverviewPresent) {
    return {
      value: `${rank}, crowded`,
      detail: "Crowded by an AI Overview in the stored search.",
    };
  }
  return { value: `${rank}, ${crowding}`, detail: crowdDetail };
}

export function buildVitalsTiles(input: {
  serp: VerdictSerpInput | null;
  speed: VerdictSpeedInput | null;
  moz: StoredMozSiteInput | null;
}): VitalsTilesView {
  const speed: VitalTile =
    input.speed?.mobileLcpSeconds != null
      ? {
          id: "speed",
          label: "Mobile speed",
          value: formatLcpSeconds(input.speed.mobileLcpSeconds),
          detail: "Largest Contentful Paint, from a stored PageSpeed result.",
          tone: lcpTone(input.speed.mobileLcpSeconds),
          source: `${input.speed.source} (${input.speed.provider})`,
          asOf: input.speed.pulledAt,
        }
      : {
          id: "speed",
          label: "Mobile speed",
          value: "Unknown",
          detail: VITALS_SPEED_UNKNOWN,
          tone: "unknown",
          source: "Source: none yet",
          asOf: null,
        };

  const search: VitalTile = input.serp
    ? {
        id: "search",
        label: "Search appearance",
        ...searchValue(input.serp),
        tone: searchAppearanceTone(input.serp),
        source: `${input.serp.source} (${input.serp.provider})`,
        asOf: input.serp.pulledAt,
      }
    : {
        id: "search",
        label: "Search appearance",
        value: "Unknown",
        detail: "No stored search result for this project yet.",
        tone: "unknown",
        source: "Source: none yet",
        asOf: null,
      };

  if (!input.moz) {
    const pending = (id: "strength" | "spam", label: string): VitalTile => ({
      id,
      label,
      value: VITALS_PENDING_MOZ,
      detail: "Authority overview has not been pulled into the in-app cache.",
      tone: "pending",
      source: "Source: none yet",
      asOf: null,
    });
    return {
      speed,
      search,
      strength: pending("strength", "Site strength (Moz)"),
      spam: pending("spam", "Spam risk"),
    };
  }

  const mozSource = `${input.moz.source} (${input.moz.provider})`;
  const strength: VitalTile = {
    id: "strength",
    label: "Site strength (Moz)",
    value:
      input.moz.domainAuthority === null
        ? "Unknown"
        : `Domain Authority ${formatMozMetric(input.moz.domainAuthority)}`,
    detail:
      "Domain Authority is shown without a color; one snapshot is not a trend.",
    tone: "neutral",
    source: mozSource,
    asOf: input.moz.pulledAt,
  };
  const spam: VitalTile = {
    id: "spam",
    label: "Spam risk",
    value: formatMozSpamScore(input.moz.spamScore),
    detail:
      input.moz.spamScore === -1
        ? "Moz does not have enough data to score this site."
        : "Colored from the stored Moz spam score (0–10 green, 11–30 yellow, over 30 red).",
    tone:
      input.moz.spamScore === null || input.moz.spamScore === -1
        ? "unknown"
        : spamTone(input.moz.spamScore),
    source: mozSource,
    asOf: input.moz.pulledAt,
  };
  return { speed, search, strength, spam };
}
