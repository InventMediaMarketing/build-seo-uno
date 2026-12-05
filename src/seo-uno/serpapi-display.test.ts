import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  displayUrlForSerpLink,
  formatOrganicRow,
  serpApiEmptyHintCopy,
  serpApiFormHint,
  serpApiHeaderCopy,
  serpApiUsageView,
  shouldShowSerpApiEmptyHint,
} from "@/seo-uno/serpapi-display";
import { parseGoogleRows } from "@/seo-uno/serpapi-parse";
import { SERPAPI_PROVIDER, SERPAPI_SOURCE } from "@/seo-uno/serpapi-constants";

describe("serpApiUsageView", () => {
  it("prefers the run result so the status panel leaves 0/250 after a live pull", () => {
    const status = { searchesUsed: 0, searchesLeft: 250, monthlyCap: 250 };
    const result = { searchesUsed: 1, searchesLeft: 249, monthlyCap: 250 };
    expect(serpApiUsageView(status, result)).toEqual(result);
    expect(serpApiUsageView(status, undefined)).toEqual(status);
  });
});

describe("shouldShowSerpApiEmptyHint", () => {
  it("hides the mocked / not-connected copy when live or cached rows exist", () => {
    expect(shouldShowSerpApiEmptyHint(undefined)).toBe(true);
    expect(shouldShowSerpApiEmptyHint({ rows: [] })).toBe(true);
    expect(
      shouldShowSerpApiEmptyHint({
        rows: [
          {
            kind: "organic",
            position: 1,
            title: "Thankful Vibe",
            link: "https://thankfulvibe.com/",
            displayedLink: "thankfulvibe.com",
            snippet: null,
            source: SERPAPI_SOURCE,
            provider: SERPAPI_PROVIDER,
            pulledAt: "2026-12-05T17:32:13.000Z",
          },
        ],
      }),
    ).toBe(false);
  });
});

describe("formatOrganicRow", () => {
  it("shows rank, title, and the displayed_link or URL as the link text", () => {
    const [row] = parseGoogleRows(
      {
        organic_results: [
          {
            position: 1,
            title: "Thankful Vibe",
            link: "https://thankfulvibe.com/",
            displayed_link: "thankfulvibe.com",
          },
        ],
      },
      "2026-12-05T17:32:13.000Z",
    );
    if (!row || row.kind !== "organic") {
      throw new Error("expected an organic row");
    }
    expect(formatOrganicRow(row)).toEqual({
      rankLabel: "#1",
      title: "Thankful Vibe",
      href: "https://thankfulvibe.com/",
      displayUrl: "thankfulvibe.com",
    });
  });

  it("falls back to the link host and path when displayed_link is missing", () => {
    expect(displayUrlForSerpLink("https://thankfulvibe.com/shop", null)).toBe(
      "thankfulvibe.com/shop",
    );
  });
});

describe("live-serp page wiring", () => {
  it("refreshes usage after a run and renders organic rows through the formatter", () => {
    const source = readFileSync(
      "src/routes/_app/p/$projectId/live-serp.tsx",
      "utf8",
    );
    expect(source).toContain("onSuccess");
    expect(source).toContain("status.refetch()");
    expect(source).toContain("usageGauges.refetch()");
    expect(source).toContain("VendorUsagePanel");
    expect(source).toContain("getVendorUsage");
    expect(source).toContain("shouldShowSerpApiEmptyHint");
    expect(source).toContain("serpApiHeaderCopy");
    expect(source).toContain("serpApiFormHint");
    expect(source).toContain("serpApiEmptyHintCopy");
    expect(source).toContain("formatOrganicRow");
    expect(source).not.toContain("Flag:");
    expect(source).not.toContain("Key present");
  });
});

describe("serpApi connected vs flagged-off copy", () => {
  it("keeps flagged-off wording only when the flag is off or the key is missing", () => {
    expect(serpApiHeaderCopy(false)).toContain(
      "Flagged off and mocked until SERPAPI_API_KEY is set",
    );
    expect(serpApiHeaderCopy(true)).not.toContain("Flagged off and mocked");
    expect(serpApiHeaderCopy(true)).toContain("Live SerpApi searches");
    expect(serpApiFormHint(false)).toContain(
      "stays disabled while the flag is off",
    );
    expect(serpApiFormHint(true)).not.toContain("mocked state");
    expect(serpApiFormHint(true)).toContain("This form is live");
    expect(serpApiEmptyHintCopy(false, undefined)).toContain(
      "Mocked / not-connected: no rows",
    );
    expect(serpApiEmptyHintCopy(true, undefined)).toBe(
      "No rows yet. A live or cached result will list competitor rankings, SERP features, and shopping engine rows, each with source, provider and pulled_at.",
    );
    expect(serpApiEmptyHintCopy(true, undefined)).not.toContain("Mocked");
    expect(
      serpApiEmptyHintCopy(true, {
        rows: [
          {
            kind: "organic",
            position: 1,
            title: "Thankful Vibe",
            link: "https://thankfulvibe.com/",
            displayedLink: "thankfulvibe.com",
            snippet: null,
            source: SERPAPI_SOURCE,
            provider: SERPAPI_PROVIDER,
            pulledAt: "2026-12-05T17:32:13.000Z",
          },
        ],
      }),
    ).toBeNull();
  });
});
