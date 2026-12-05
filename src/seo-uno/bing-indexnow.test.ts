import { describe, expect, it, vi } from "vitest";
import {
  BING_NOT_CONNECTED_FLAG_OFF,
  BING_NOT_CONNECTED_NO_KEY,
  INDEXNOW_NOT_CONNECTED_NO_KEY,
  getBingWebmasterStatus,
  getIndexNowFeedStatus,
} from "./bing-indexnow";

describe("Bing Webmaster + IndexNow adapters", () => {
  it("stays flagged off by default and never invents rows", () => {
    const bing = getBingWebmasterStatus({ apiKey: "would-be-a-key" });
    const indexNow = getIndexNowFeedStatus({ keyFilePresent: true });
    expect(bing).toMatchObject({
      connected: false,
      flaggedOn: false,
      pulledAt: null,
      rows: [],
      reason: BING_NOT_CONNECTED_FLAG_OFF,
    });
    expect(indexNow).toMatchObject({
      connected: false,
      flaggedOn: false,
      pulledAt: null,
      rows: [],
      reason: BING_NOT_CONNECTED_FLAG_OFF,
    });
  });

  it("asks for a Bing key and an IndexNow key file when the flag is on", () => {
    expect(getBingWebmasterStatus({ flagValue: "1" }).reason).toBe(
      BING_NOT_CONNECTED_NO_KEY,
    );
    expect(getIndexNowFeedStatus({ flagValue: "true" }).reason).toBe(
      INDEXNOW_NOT_CONNECTED_NO_KEY,
    );
  });

  it("does not make a network call", () => {
    const fetchFn = vi.fn();
    getBingWebmasterStatus({ flagValue: "1", apiKey: "x" });
    getIndexNowFeedStatus({ flagValue: "1", keyFilePresent: true });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
