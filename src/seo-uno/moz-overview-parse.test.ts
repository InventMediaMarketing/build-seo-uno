import { describe, expect, it } from "vitest";
import { MOZ_INTERSECT_LIMIT } from "./moz";
import {
  competitorsByRelevance,
  intersectReservedRows,
  parseCompetitors,
  parseIntersect,
  parseRankingCount,
  parseRankingKeywords,
  parseTopPages,
  rankingReservedRows,
  topCompetitorDomains,
} from "./moz-overview-parse";

describe("domain overview field mapping", () => {
  it("maps top-page fields and drops domain-level forest counts", () => {
    const parsed = parseTopPages({
      result: {
        top_pages: [
          {
            page: "thankfulvibe.com/shop",
            title: "Shop",
            page_authority: 22,
            root_domains_to_page: 8,
            external_pages_to_page: 11,
            http_code: 200,
            last_crawled: "2026-11-02",
            domain_authority: 4,
            spam_score: 1,
            pages_to_root_domain: 999,
          },
        ],
      },
    });
    expect(parsed.rows[0]).toEqual({
      page: "thankfulvibe.com/shop",
      title: "Shop",
      pageAuthority: 22,
      linkingDomains: 8,
      externalLinkingPages: 11,
      httpCode: 200,
      lastCrawled: "2026-11-02",
    });
    expect(JSON.stringify(parsed)).not.toContain("999");
    expect(parsed.rows[0]).not.toHaveProperty("domainAuthority");
  });

  it("rolls official rank buckets and does not invent missing ranks as zero", () => {
    const parsed = parseRankingCount({
      result: {
        ranking_keyword_count: {
          total: 10,
          position: {
            rank_1: 2,
            rank_2: 1,
            rank_3: 1,
            rank_4: 3,
            rank_10: 1,
            rank_11: 2,
          },
        },
      },
    });
    expect(parsed.total).toBe(10);
    expect(parsed.positions1to3).toBe(4);
    expect(parsed.positions4to10).toBe(4);
    expect(parsed.positions11to20).toBe(2);
    expect(parsed.positions21to50).toBeNull();
  });

  it("maps ranking list fields and keeps null volume and difficulty", () => {
    const parsed = parseRankingKeywords({
      result: {
        ranking_keywords: [
          {
            keyword: "thankful vibe",
            rank_position: 12,
            ranking_page: "https://thankfulvibe.com/",
            volume: null,
            difficulty: null,
          },
        ],
      },
    });
    expect(parsed.rows[0]?.keyword).toBe("thankful vibe");
    expect(parsed.rows[0]?.rankPosition).toBe(12);
    expect(parsed.rows[0]?.volume).toBeNull();
    expect(parsed.rows[0]?.difficulty).toBeNull();
  });

  it("maps competitor fields and orders display by relevance without changing cache order", () => {
    const parsed = parseCompetitors({
      result: {
        competitors: [
          {
            domain: "b.example",
            relevance: 10,
            domain_authority: 20,
            keywords: ["tea"],
          },
          {
            domain: "a.example",
            relevance: 40,
            overlap: 5,
            proximity: 6,
            rivalry: 7,
            keywords: ["gift"],
          },
        ],
      },
    });
    expect(parsed.rows[0]?.domain).toBe("b.example");
    expect(
      competitorsByRelevance(parsed.rows).map((row) => row.domain),
    ).toEqual(["a.example", "b.example"]);
    expect(topCompetitorDomains(parsed.rows, 2)).toEqual([
      "a.example",
      "b.example",
    ]);
    expect(parsed.rows[1]?.keywords).toEqual(["gift"]);
  });

  it("maps link-gap fields and charges N times the result count", () => {
    const parsed = parseIntersect(
      {
        result: {
          is_linking_to: [{ query: "https://a.example", scope: "domain" }],
          not_linking_to: [
            { query: "https://thankfulvibe.com", scope: "domain" },
          ],
          link_intersects: [
            {
              page: "source.example/post",
              title: "Post",
              domain_authority: 30,
              spam_score: -1,
              matching_target_indexes: [0],
              matching_source_pages: [
                { page: "source.example/post", page_authority: 18 },
                { page: "source.example/other", page_authority: 10 },
              ],
            },
          ],
        },
      },
      ["a.example"],
    );
    expect(parsed.rows[0]?.domain).toBe("source.example");
    expect(parsed.rows[0]?.linksTo).toEqual(["a.example"]);
    expect(parsed.rows[0]?.exampleSourcePage).toBe("source.example/post");
    expect(parsed.rows[0]?.matchingSourcePageCount).toBe(2);
    expect(parsed.targetCount).toBe(2);
    expect(intersectReservedRows(0)).toBe(0);
    expect(intersectReservedRows(1)).toBe(20);
    expect(intersectReservedRows(2)).toBe(30);
    expect(MOZ_INTERSECT_LIMIT).toBe(10);
  });
});

it("reserves 26 rows for a first ranking pull and the remaining method after a partial cache", () => {
  expect(rankingReservedRows(false, false)).toBe(26);
  expect(rankingReservedRows(true, true)).toBe(26);
  expect(rankingReservedRows(true, false)).toBe(25);
  expect(rankingReservedRows(false, true)).toBe(1);
});
