/**
 * Shared site brief for humans and bots. Built only from already-computed
 * verdict, vitals, and usage views. Missing figures stay null or pending.
 * Nothing is invented, and this module never calls a vendor client.
 */
import type { VendorUsageView } from "@/seo-uno/vendor-usage";
import {
  crowdingLabel,
  type GoogleConnectionStatus,
  type VerdictLine,
} from "@/seo-uno/verdict-line";
import {
  organicRankTone,
  type TileTone,
  type VitalTile,
  type StoredMozSiteInput,
  type VitalsTilesView,
} from "@/seo-uno/vitals-tiles";

export type BriefStatus = "green" | "yellow" | "red" | "unknown";

export type BriefConnection = {
  connected: boolean;
  label: string | null;
  figures: null;
};

export type BriefVital = {
  label: string;
  value: string;
  status: TileTone;
  detail: string | null;
  source: string;
  as_of: string | null;
};

export type SiteBrief = {
  site: string;
  as_of: string | null;
  headline: string;
  thin: boolean;
  thin_note: string | null;
  first_check_note: string | null;
  overall_status: BriefStatus;
  overall_status_reason: string | null;
  serp: {
    query: string;
    geo: string | null;
    organic_position: number | null;
    organic_status: BriefStatus;
    ai_overview_present: boolean;
    people_also_ask_count: number;
    people_also_ask: string[];
    features_above_organic: number;
    crowding: "clean" | "crowded" | "buried";
    cached: boolean;
    rerun_cost: 0;
  } | null;
  speed: {
    mobile_performance_score: null;
    mobile_lcp_seconds: number | null;
    mobile_status: TileTone;
    desktop_performance_score: null;
    desktop_lcp_seconds: null;
    rule: "green <= 2.5s; yellow > 2.5s to 4.0s; red > 4.0s; LCP overrides score";
  };
  vitals: {
    speed: BriefVital;
    search: BriefVital;
    strength: BriefVital;
    spam: BriefVital;
  };
  authority_moz: {
    domain_authority: number | null;
    spam_score: number | null;
    status: TileTone;
    source: string;
    as_of: string | null;
  } | null;
  connections: {
    gsc: BriefConnection;
    ga4: BriefConnection;
  };
  quotas: {
    serpapi_monthly: {
      used: number | null;
      hard_cap: number | null;
      remaining: number | null;
      as_of: string | null;
      bots_allowed_live_pull: false;
    };
    moz_monthly_rows: {
      used: number | null;
      hard_cap: number | null;
      remaining: number | null;
      as_of: string | null;
      bots_allowed_live_pull: false;
    };
    dataforseo_daily_usd: {
      used_usd: number | null;
      hard_cap_usd: number | null;
      remaining_usd: number | null;
      as_of: string | null;
      bots_allowed_live_pull: false;
    };
  };
  sources: string[];
};

const LCP_RULE =
  "green <= 2.5s; yellow > 2.5s to 4.0s; red > 4.0s; LCP overrides score" as const;

const STATUS_RANK: Record<BriefStatus, number> = {
  unknown: 0,
  green: 1,
  yellow: 2,
  red: 3,
};

export function peopleAlsoAskFromRows(
  rows: Array<{ kind: string; feature?: string; title?: string | null }>,
): string[] {
  const questions: string[] = [];
  for (const row of rows) {
    if (row.kind !== "feature" || row.feature !== "people_also_ask") continue;
    const title = row.title?.trim();
    if (title) questions.push(title);
  }
  return questions;
}

export function overallStatus(tones: TileTone[]): BriefStatus {
  let worst: BriefStatus = "unknown";
  for (const tone of tones) {
    if (tone !== "green" && tone !== "yellow" && tone !== "red") continue;
    if (STATUS_RANK[tone] > STATUS_RANK[worst]) worst = tone;
  }
  return worst;
}

export function overallStatusReason(input: {
  status: BriefStatus;
  tiles: VitalsTilesView;
  verdict: VerdictLine;
}): string | null {
  const { status, tiles, verdict } = input;
  if (status === "unknown") return null;
  if (status === "red") {
    if (tiles.speed.tone === "red") return "mobile_lcp_over_4s";
    if (tiles.search.tone === "red") return "serp_buried";
    if (tiles.spam.tone === "red") return "moz_spam_over_30";
    return "red_vital";
  }
  if (status === "yellow") {
    if (tiles.speed.tone === "yellow") return "mobile_lcp_slow";
    if (tiles.search.tone === "yellow") {
      return verdict.serp &&
        crowdingLabel(verdict.serp.featuresAboveCount) === "crowded"
        ? "search_crowded"
        : "search_rank_4_to_10";
    }
    if (tiles.spam.tone === "yellow") return "moz_spam_11_to_30";
    return "yellow_vital";
  }
  return null;
}

function vitalFromTile(tile: VitalTile): BriefVital {
  return {
    label: tile.label,
    value: tile.value,
    status: tile.tone,
    detail: tile.detail,
    source: tile.source,
    as_of: tile.asOf,
  };
}

function quotaSlice(
  view: VendorUsageView["serpapi"] | VendorUsageView["moz"],
): {
  used: number | null;
  hard_cap: number | null;
  remaining: number | null;
  as_of: string | null;
  bots_allowed_live_pull: false;
} {
  return {
    used: view.used,
    hard_cap: view.cap,
    remaining: view.left,
    as_of: view.asOf,
    bots_allowed_live_pull: false,
  };
}

function organicBriefStatus(serp: VerdictLine["serp"]): BriefStatus {
  if (!serp?.siteOnSerp || serp.organicPosition === null) return "unknown";
  const tone = organicRankTone(serp.organicPosition);
  return tone === "green" || tone === "yellow" || tone === "red"
    ? tone
    : "unknown";
}

export function buildSiteBrief(input: {
  site: string;
  verdict: VerdictLine;
  tiles: VitalsTilesView;
  usage: VendorUsageView;
  peopleAlsoAsk?: string[];
  moz?: StoredMozSiteInput | null;
  gsc?: GoogleConnectionStatus | null;
  ga4?: GoogleConnectionStatus | null;
}): SiteBrief {
  const { verdict, tiles } = input;
  const questions = input.peopleAlsoAsk ?? [];
  const status = overallStatus([
    tiles.speed.tone,
    tiles.search.tone,
    tiles.strength.tone,
    tiles.spam.tone,
  ]);
  const sources = new Set<string>();
  if (verdict.sourceLine !== "Source: none yet")
    sources.add(verdict.sourceLine);
  for (const tile of [tiles.speed, tiles.search, tiles.strength, tiles.spam]) {
    if (tile.source !== "Source: none yet") sources.add(tile.source);
  }
  const stamps = [
    verdict.asOf,
    tiles.speed.asOf,
    tiles.search.asOf,
    tiles.strength.asOf,
    tiles.spam.asOf,
  ].filter((stamp): stamp is string => Boolean(stamp));
  const asOf =
    stamps.length === 0
      ? null
      : stamps.reduce((latest, stamp) =>
          Date.parse(stamp) > Date.parse(latest) ? stamp : latest,
        );
  return {
    site: input.site,
    as_of: asOf,
    headline: verdict.sentence,
    thin: verdict.thin,
    thin_note: verdict.thinNote,
    first_check_note: verdict.firstCheckNote,
    overall_status: status,
    overall_status_reason: overallStatusReason({ status, tiles, verdict }),
    serp: verdict.serp
      ? {
          query: verdict.serp.query,
          geo: verdict.serp.location ?? null,
          organic_position: verdict.serp.organicPosition,
          organic_status: organicBriefStatus(verdict.serp),
          ai_overview_present: verdict.serp.aiOverviewPresent,
          people_also_ask_count: questions.length,
          people_also_ask: questions,
          features_above_organic: verdict.serp.featuresAboveCount,
          crowding: crowdingLabel(verdict.serp.featuresAboveCount),
          cached: true,
          rerun_cost: 0,
        }
      : null,
    speed: {
      mobile_performance_score: null,
      mobile_lcp_seconds: verdict.speed?.mobileLcpSeconds ?? null,
      mobile_status: tiles.speed.tone,
      desktop_performance_score: null,
      desktop_lcp_seconds: null,
      rule: LCP_RULE,
    },
    vitals: {
      speed: vitalFromTile(tiles.speed),
      search: vitalFromTile(tiles.search),
      strength: vitalFromTile(tiles.strength),
      spam: vitalFromTile(tiles.spam),
    },
    authority_moz: input.moz
      ? {
          domain_authority: input.moz.domainAuthority,
          spam_score: input.moz.spamScore,
          status: tiles.spam.tone,
          source: `${input.moz.source} (${input.moz.provider})`,
          as_of: input.moz.pulledAt,
        }
      : null,
    connections: {
      gsc: briefConnection(input.gsc),
      ga4: briefConnection(input.ga4),
    },
    quotas: {
      serpapi_monthly: quotaSlice(input.usage.serpapi),
      moz_monthly_rows: quotaSlice(input.usage.moz),
      dataforseo_daily_usd: {
        used_usd: input.usage.dataforseo.used,
        hard_cap_usd: input.usage.dataforseo.cap,
        remaining_usd: input.usage.dataforseo.left,
        as_of: input.usage.dataforseo.asOf,
        bots_allowed_live_pull: false,
      },
    },
    sources: [...sources],
  };
}

function briefConnection(
  status: GoogleConnectionStatus | null | undefined,
): BriefConnection {
  if (!status?.connected)
    return { connected: false, label: null, figures: null };
  return { connected: true, label: status.label, figures: null };
}
