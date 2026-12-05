import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  MOZ_NOT_ENOUGH_DATA,
  distributionBucketLabel,
  formatMozSpamScore,
  formatMozUnixSeconds,
  formatMozAnchorText,
  mozPullButtonLabel,
  mozSourceLine,
  shouldAutoPullMozSection,
} from "./moz-display";

describe("moz pull button cost labels", () => {
  it("shows the row cost before a first click and 0 rows when cached", () => {
    expect(
      mozPullButtonLabel({
        title: "authority overview",
        rows: 1,
        hasCache: false,
        refresh: false,
      }),
    ).toBe("Pull authority overview (1 row)");
    expect(
      mozPullButtonLabel({
        title: "metric history",
        rows: 4,
        hasCache: false,
        refresh: false,
      }),
    ).toBe("Pull metric history (4 rows)");
    expect(
      mozPullButtonLabel({
        title: "authority overview",
        rows: 1,
        hasCache: true,
        refresh: false,
      }),
    ).toBe("Show cached authority overview (0 rows)");
    expect(
      mozPullButtonLabel({
        title: "authority overview",
        rows: 1,
        hasCache: true,
        refresh: true,
      }),
    ).toBe("Refresh authority overview (1 row)");
    expect(
      mozPullButtonLabel({
        title: "linking domains",
        rows: 25,
        hasCache: false,
        refresh: false,
        upTo: true,
      }),
    ).toBe("Pull linking domains (up to 25 rows)");
    expect(
      mozPullButtonLabel({
        title: "recently gained/lost",
        rows: 50,
        hasCache: true,
        refresh: true,
        upTo: true,
      }),
    ).toBe("Refresh recently gained/lost (up to 50 rows)");
  });
});

describe("no auto-pull on load", () => {
  it("never auto-pulls a paid section; free quota/index may load", () => {
    expect(shouldAutoPullMozSection({ isFree: false, hasCache: false })).toBe(
      false,
    );
    expect(shouldAutoPullMozSection({ isFree: false, hasCache: true })).toBe(
      false,
    );
    expect(shouldAutoPullMozSection({ isFree: true, hasCache: false })).toBe(
      true,
    );
  });

  it("the hub page peeks and mutates; it does not auto-run paid site metrics", () => {
    const source = readFileSync("src/routes/_app/p/$projectId/moz.tsx", "utf8");
    const panels = readFileSync("src/seo-uno/moz-hub-panels.tsx", "utf8");
    const widgets = readFileSync("src/seo-uno/moz-hub-widgets.tsx", "utf8");
    const overview = readFileSync("src/seo-uno/moz-hub-overview.tsx", "utf8");
    expect(source).toContain("getMozHub");
    expect(source).toContain("pullMozHubSection");
    expect(source).toContain("useMutation");
    expect(widgets).toContain("mozPullButtonLabel");
    expect(overview).toContain("AuthorityOverviewPanel");
    expect(panels).toContain("DistributionsPanel");
    expect(source).not.toContain("enabled: connected");
    expect(source).not.toContain("getMozSiteMetrics");
  });

  it("the backlinks page peeks and mutates; it does not auto-run paid lists", () => {
    const route = readFileSync(
      "src/routes/_app/p/$projectId/backlinks.tsx",
      "utf8",
    );
    const section = readFileSync(
      "src/seo-uno/moz-backlinks-section.tsx",
      "utf8",
    );
    expect(route).toContain("MozBacklinksSection");
    expect(section).toContain("getMozBacklinks");
    expect(section).toContain("pullMozBacklinksSection");
    expect(section).toContain("useMutation");
    expect(section).not.toContain("enabled: connected");
  });
});

describe("honest empty states and source line", () => {
  it("labels spam −1 as not enough data and never as 0", () => {
    expect(formatMozSpamScore(-1)).toBe(MOZ_NOT_ENOUGH_DATA);
    expect(formatMozSpamScore(null)).toBe("—");
    expect(formatMozSpamScore(0)).toBe("0");
    expect(formatMozSpamScore(4)).toBe("4");
  });

  it("uses official distribution bucket edges from the Moz docs", () => {
    expect(distributionBucketLabel("domain_authority", 0)).toBe("1-10");
    expect(distributionBucketLabel("spam_score", 9)).toBe("91-100");
    expect(distributionBucketLabel("root_domains", 0)).toBe("0");
    expect(distributionBucketLabel("root_domains", 9)).toBe("100000000+");
    expect(distributionBucketLabel("domain_authority", 99)).toBe("Bucket 100");
  });

  it("formats period timestamps in ET and builds a source line", () => {
    // 1796112000 = 2026-12-01 03:00 AM ET (Pacific midnight Dec 1).
    expect(formatMozUnixSeconds(1796112000)).toBe("2026-12-01 3:00:00 AM ET");
    const line = mozSourceLine({
      method: "data.site.metrics.fetch",
      pulledAt: "2026-12-05T17:32:13.000Z",
      fromCache: true,
      rowsCharged: 1,
    });
    expect(line).toContain("Source: Moz API data.site.metrics.fetch");
    expect(line).toContain("Provider: Moz");
    expect(line).toContain("2026-12-05 12:32:13 PM ET");
    expect(line).toContain("cached, 0 rows");
  });

  it("labels blank or null-character anchors as empty", () => {
    expect(formatMozAnchorText(null)).toBe("(empty anchor)");
    expect(formatMozAnchorText("")).toBe("(empty anchor)");
    expect(formatMozAnchorText("   ")).toBe("(empty anchor)");
    expect(formatMozAnchorText("\u0000")).toBe("(empty anchor)");
    expect(formatMozAnchorText("thankful vibe")).toBe("thankful vibe");
  });
});
