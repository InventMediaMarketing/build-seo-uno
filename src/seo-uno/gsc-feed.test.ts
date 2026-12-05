import { describe, expect, it } from "vitest";
import { GSC_PROVIDER, GSC_SOURCE, gscProvenance } from "./gsc-feed";

describe("gscProvenance", () => {
  it("labels a connected pull with source, provider, pulledAt and the property", () => {
    const pulledAt = new Date("2026-12-04T22:30:00-05:00");
    expect(
      gscProvenance({
        connected: true,
        siteUrl: "https://thankfulvibe.com/",
        pulledAt,
      }),
    ).toEqual({
      provider: GSC_PROVIDER,
      source: GSC_SOURCE,
      pulledAt: pulledAt.toISOString(),
      siteUrl: "https://thankfulvibe.com/",
    });
  });

  it("does not invent a pull time or property when Search Console is not connected", () => {
    expect(gscProvenance({ connected: false })).toEqual({
      provider: GSC_PROVIDER,
      source: GSC_SOURCE,
      pulledAt: null,
      siteUrl: null,
    });
  });
});
