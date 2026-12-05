/**
 * seo.uno provenance for Search Console rows. OpenSEO already ships the
 * Insights page (clicks, impressions, CTR, position, by query and page,
 * date ranges, previous-period compare). This module only names the source
 * so every report is labeled with provider, source and pulled_at.
 */

export const GSC_PROVIDER = "Google Search Console";
export const GSC_SOURCE = "Google Search Console Search Analytics API";

export type GscProvenanceConnected = {
  provider: typeof GSC_PROVIDER;
  source: typeof GSC_SOURCE;
  pulledAt: string;
  siteUrl: string | null;
};

export type GscProvenanceDisconnected = {
  provider: typeof GSC_PROVIDER;
  source: typeof GSC_SOURCE;
  pulledAt: null;
  siteUrl: null;
};

export function gscProvenance(input: {
  connected: true;
  siteUrl?: string | null;
  pulledAt?: Date;
}): GscProvenanceConnected;
export function gscProvenance(input: {
  connected: false;
}): GscProvenanceDisconnected;
export function gscProvenance(input: {
  connected: boolean;
  siteUrl?: string | null;
  pulledAt?: Date;
}): GscProvenanceConnected | GscProvenanceDisconnected {
  if (!input.connected) {
    return {
      provider: GSC_PROVIDER,
      source: GSC_SOURCE,
      pulledAt: null,
      siteUrl: null,
    };
  }
  return {
    provider: GSC_PROVIDER,
    source: GSC_SOURCE,
    pulledAt: (input.pulledAt ?? new Date()).toISOString(),
    siteUrl: input.siteUrl ?? null,
  };
}
