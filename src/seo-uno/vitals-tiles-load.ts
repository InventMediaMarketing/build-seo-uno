/**
 * Load overview tiles from already-stored SerpApi and Moz cache only.
 * This module never calls a vendor client.
 */
import { peekMozSection } from "@/seo-uno/moz-fetch";
import { parseSiteMetrics } from "@/seo-uno/moz-parse";
import type { MozCacheStore } from "@/seo-uno/moz";
import {
  loadVerdictLine,
  type VerdictLoadInput,
} from "@/seo-uno/verdict-line-load";
import {
  buildVitalsTiles,
  type StoredMozSiteInput,
  type VitalsTilesView,
} from "@/seo-uno/vitals-tiles";

export type VitalsTilesLoadInput = VerdictLoadInput & {
  mozStore?: MozCacheStore | null;
};

async function storedMozSite(
  store: MozCacheStore | null | undefined,
  siteHost: string,
): Promise<StoredMozSiteInput | null> {
  if (!store || !siteHost.trim()) return null;
  const peeked = await peekMozSection(store, "site", siteHost);
  if (!peeked) return null;
  const metrics = parseSiteMetrics(peeked.payload);
  return {
    domainAuthority: metrics.domainAuthority,
    spamScore: metrics.spamScore,
    pulledAt: peeked.pulledAt,
    source: "stored Moz site metrics",
    provider: "Moz",
  };
}

export async function loadVitalsTiles(
  input: VitalsTilesLoadInput,
): Promise<VitalsTilesView> {
  void input.fetch;
  const [verdict, moz] = await Promise.all([
    loadVerdictLine(input),
    storedMozSite(input.mozStore, input.siteHost),
  ]);
  return buildVitalsTiles({
    serp: verdict.serp,
    speed: input.speed ?? null,
    moz,
  });
}
