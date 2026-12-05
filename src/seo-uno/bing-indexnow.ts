/**
 * seo.uno Bing Webmaster + IndexNow adapters.
 *
 * Behind SEO_UNO_BING_INDEXNOW_ENABLED (default OFF). When the flag is off,
 * or a key is missing, the adapter returns a clear not-connected result and
 * makes no network call. Tests use mocks only. Do not call Bing or IndexNow
 * live from this module until Giaco/Webby set a Bing API key and an IndexNow
 * key file on each site.
 */

import { isBingIndexNowEnabled } from "@/seo-uno/flags";

export const BING_PROVIDER = "Bing Webmaster Tools";
export const BING_SOURCE = "Bing Webmaster API";
export const INDEXNOW_PROVIDER = "IndexNow";
export const INDEXNOW_SOURCE = "IndexNow (https://www.bing.com/indexnow)";

export const BING_NOT_CONNECTED_FLAG_OFF =
  "flagged off: SEO_UNO_BING_INDEXNOW_ENABLED is not on. No Bing or IndexNow calls are made.";
export const BING_NOT_CONNECTED_NO_KEY =
  "not connected: no Bing Webmaster API key. Giaco or Webby must add BING_WEBMASTER_API_KEY after the flag is on.";
export const INDEXNOW_NOT_CONNECTED_NO_KEY =
  "not connected: no IndexNow key file on this site. Giaco or Webby must place the key file on the site (do not have this bot touch WordPress or DNS).";

export type FeedStatus = {
  connected: boolean;
  flaggedOn: boolean;
  provider: string;
  source: string;
  pulledAt: null;
  rows: [];
  reason: string;
};

export function getBingWebmasterStatus(input: {
  flagValue?: string | null;
  apiKey?: string | null;
}): FeedStatus {
  const flaggedOn = isBingIndexNowEnabled(input.flagValue);
  if (!flaggedOn) {
    return {
      connected: false,
      flaggedOn: false,
      provider: BING_PROVIDER,
      source: BING_SOURCE,
      pulledAt: null,
      rows: [],
      reason: BING_NOT_CONNECTED_FLAG_OFF,
    };
  }
  if (!input.apiKey?.trim()) {
    return {
      connected: false,
      flaggedOn: true,
      provider: BING_PROVIDER,
      source: BING_SOURCE,
      pulledAt: null,
      rows: [],
      reason: BING_NOT_CONNECTED_NO_KEY,
    };
  }
  // Live Bing calls are not implemented while the flag is being introduced
  // off + mocked. A later job can add the Webmaster fetch behind this gate.
  return {
    connected: false,
    flaggedOn: true,
    provider: BING_PROVIDER,
    source: BING_SOURCE,
    pulledAt: null,
    rows: [],
    reason:
      "not connected: Bing adapter is mocked and does not make live calls yet.",
  };
}

export function getIndexNowFeedStatus(input: {
  flagValue?: string | null;
  keyFilePresent?: boolean;
}): FeedStatus {
  const flaggedOn = isBingIndexNowEnabled(input.flagValue);
  if (!flaggedOn) {
    return {
      connected: false,
      flaggedOn: false,
      provider: INDEXNOW_PROVIDER,
      source: INDEXNOW_SOURCE,
      pulledAt: null,
      rows: [],
      reason: BING_NOT_CONNECTED_FLAG_OFF,
    };
  }
  if (!input.keyFilePresent) {
    return {
      connected: false,
      flaggedOn: true,
      provider: INDEXNOW_PROVIDER,
      source: INDEXNOW_SOURCE,
      pulledAt: null,
      rows: [],
      reason: INDEXNOW_NOT_CONNECTED_NO_KEY,
    };
  }
  return {
    connected: false,
    flaggedOn: true,
    provider: INDEXNOW_PROVIDER,
    source: INDEXNOW_SOURCE,
    pulledAt: null,
    rows: [],
    reason:
      "not connected: IndexNow adapter is mocked and does not submit URLs while this flag is being introduced.",
  };
}
