/**
 * Load the shared site brief from already-stored caches only.
 * This module never calls a vendor client.
 */
import { peekMozSection } from "@/seo-uno/moz-fetch";
import { parseSiteMetrics } from "@/seo-uno/moz-parse";
import type { MozCacheStore } from "@/seo-uno/moz";
import type { VendorUsageView } from "@/seo-uno/vendor-usage";
import {
  loadVendorUsage,
  type VendorUsageStores,
} from "@/seo-uno/vendor-usage-load";
import { normalizeHost } from "@/seo-uno/verdict-line";
import {
  loadCachedSerp,
  serpInputFromCached,
  type VerdictLoadInput,
} from "@/seo-uno/verdict-line-load";
import { buildVerdictLine } from "@/seo-uno/verdict-line";
import {
  buildVitalsTiles,
  type StoredMozSiteInput,
} from "@/seo-uno/vitals-tiles";
import {
  buildSiteBrief,
  peopleAlsoAskFromRows,
  type SiteBrief,
} from "@/seo-uno/site-brief";

export type SiteBriefLoadInput = VerdictLoadInput & {
  mozStore?: MozCacheStore | null;
  usage?: VendorUsageView;
  usageStores?: VendorUsageStores;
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

export async function loadSiteBrief(
  input: SiteBriefLoadInput,
): Promise<SiteBrief> {
  void input.fetch;
  const siteHost = normalizeHost(input.siteHost);
  const cached = await loadCachedSerp(input);
  const serp =
    cached && siteHost ? serpInputFromCached(cached, siteHost) : null;
  const moz = await storedMozSite(input.mozStore, siteHost);
  const verdict = buildVerdictLine({
    serp,
    speed: input.speed ?? null,
    gsc: input.gsc ?? null,
    ga4: input.ga4 ?? null,
  });
  const tiles = buildVitalsTiles({
    serp,
    speed: input.speed ?? null,
    moz,
  });
  const usage = input.usage ?? (await loadVendorUsage(input.usageStores ?? {}));
  return buildSiteBrief({
    site: siteHost,
    verdict,
    tiles,
    usage,
    peopleAlsoAsk: cached ? peopleAlsoAskFromRows(cached.rows) : [],
    moz,
    gsc: input.gsc ?? null,
    ga4: input.ga4 ?? null,
  });
}
