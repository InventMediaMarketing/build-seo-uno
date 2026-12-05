import { describe, expect, it, vi } from "vitest";
import {
  MOZ_JSONRPC_ID_PATTERN,
  MOZ_LIST_LIMIT,
  MOZ_METHOD_ANCHORS,
  MOZ_METHOD_GAINED,
  MOZ_METHOD_LINKS,
  MOZ_METHOD_LINKING_DOMAINS,
  MOZ_METHOD_LOST,
  MOZ_ROW_COST,
  memoryMozStore,
  mozCacheKey,
} from "./moz";
import { peekMozSection } from "./moz-fetch";
import {
  MOZ_LINK_LIST_SCOPE,
  MOZ_LIST_FILTERS,
  MOZ_LIST_SORT,
  fetchMozAnchors,
  fetchMozGainedDomains,
  fetchMozLinkingDomains,
  fetchMozLinks,
  fetchMozLostDomains,
} from "./moz-backlinks-fetch";
import {
  listRowsCharged,
  parseAnchors,
  parseGainedDomains,
  parseLinkingDomains,
  parseLinks,
  parseLostDomains,
} from "./moz-backlinks-parse";

const now = () => new Date("2026-12-05T20:00:00.000Z");
const month = "2026-12";
const query = "https://thankfulvibe.com/";

function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

function deps(
  store: ReturnType<typeof memoryMozStore>,
  fetchFn: (input: string, init?: RequestInit) => Promise<Response>,
) {
  return {
    fetch: fetchFn,
    store,
    throttle: { lastRequestAtMs: null as number | null },
    now,
    cap: 2500,
    minIntervalMs: 0,
  };
}

function readRpc(init?: RequestInit): {
  id: string;
  method: string;
  params: unknown;
} {
  const rawBody = init?.body;
  if (typeof rawBody !== "string") throw new Error("expected string body");
  const parsed: unknown = JSON.parse(rawBody);
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error("expected object");
  }
  if (!("id" in parsed) || typeof parsed.id !== "string") {
    throw new Error("expected id");
  }
  if (!("method" in parsed) || typeof parsed.method !== "string") {
    throw new Error("expected method");
  }
  return {
    id: parsed.id,
    method: parsed.method,
    params: "params" in parsed ? parsed.params : null,
  };
}

describe("backlinks field mapping", () => {
  it("maps linking-domain list fields and drops source forest counts", () => {
    const parsed = parseLinkingDomains({
      result: {
        linking_domains: [
          {
            site_metrics: {
              root_domain: "example.com",
              title: "Example",
              domain_authority: 44,
              spam_score: -1,
              link_propensity: 0.1,
              pages_to_page: 999,
              last_crawled: "2026-11-02",
              http_code: 200,
              page_authority: 50,
            },
            link_propensity: 0.2,
            targeted_pages: 3,
            targeted_nofollow_pages: 1,
            targeted_redirect_pages: 2,
            targeted_deleted_pages: 0,
          },
        ],
      },
    });
    expect(parsed.rows).toEqual([
      {
        rootDomain: "example.com",
        title: "Example",
        domainAuthority: 44,
        spamScore: -1,
        linkPropensity: 0.2,
        targetedPages: 3,
        targetedNofollowPages: 1,
        targetedRedirectPages: 2,
        targetedDeletedPages: 0,
      },
    ]);
    expect(JSON.stringify(parsed)).not.toContain("999");
    expect(parsed.rows[0]).not.toHaveProperty("lastCrawled");
    expect(parsed.rows[0]).not.toHaveProperty("pageAuthority");
  });

  it("maps individual link fields and hides empty date_disappeared", () => {
    const parsed = parseLinks({
      result: {
        links: [
          {
            source_site_metrics: {
              page: "https://source.example/post",
              root_domain: "source.example",
              title: "Source",
              domain_authority: 30,
              page_authority: 22,
              spam_score: 4,
              pages_to_page: 888,
            },
            target_site_metrics: {
              page: "https://thankfulvibe.com/shop",
              root_domain: "thankfulvibe.com",
            },
            anchor_text: "thankful vibe",
            date_first_seen: "2026-01-02",
            date_last_seen: "2026-11-04",
            date_disappeared: "",
            nofollow: true,
            redirect: false,
            rel_canonical: true,
            via_redirect: false,
            via_rel_canonical: false,
          },
        ],
      },
    });
    expect(parsed.rows[0]?.sourcePage).toBe("https://source.example/post");
    expect(parsed.rows[0]?.sourceDomain).toBe("source.example");
    expect(parsed.rows[0]?.targetPage).toBe("https://thankfulvibe.com/shop");
    expect(parsed.rows[0]?.anchorText).toBe("thankful vibe");
    expect(parsed.rows[0]?.dateDisappeared).toBeNull();
    expect(parsed.rows[0]?.nofollow).toBe(true);
    expect(parsed.rows[0]?.relCanonical).toBe(true);
    expect(JSON.stringify(parsed)).not.toContain("888");
  });

  it("maps gained and lost date fields only from the official response keys", () => {
    const gained = parseGainedDomains({
      result: {
        gained_linking_domains: [
          {
            site_metrics: {
              root_domain: "new.example",
              title: "New",
              domain_authority: 12,
              spam_score: 0,
              pages_to_page: 7,
            },
            targeted_pages: 2,
            date_gained: "2026-11-20",
          },
        ],
      },
    });
    const lost = parseLostDomains({
      result: {
        lost_linking_domains: [
          {
            site_metrics: {
              root_domain: "gone.example",
              title: "Gone",
              domain_authority: 8,
              spam_score: 1,
            },
            targeted_pages: 1,
            date_lost: "2026-11-01",
          },
        ],
      },
    });
    expect(gained.rows[0]?.dateGained).toBe("2026-11-20");
    expect(gained.rows[0]?.targetedPages).toBe(2);
    expect(JSON.stringify(gained)).not.toContain("7");
    expect(lost.rows[0]?.dateLost).toBe("2026-11-01");
    expect(lost.rows[0]?.rootDomain).toBe("gone.example");
  });

  it("maps anchor text counts and keeps a blank text for the empty label", () => {
    const parsed = parseAnchors({
      result: {
        anchor_texts: [
          {
            text: "thankful vibe",
            external_root_domains: 4,
            external_pages: 9,
          },
          { text: "", external_root_domains: 1, external_pages: 1 },
        ],
      },
    });
    expect(parsed.rows[0]?.text).toBe("thankful vibe");
    expect(parsed.rows[0]?.externalRootDomains).toBe(4);
    expect(parsed.rows[1]?.text).toBe("");
  });

  it("charges the actual number of returned list rows, not the reserved limit", () => {
    expect(
      listRowsCharged({ result: { links: [{}, {}, {}] } }, "links", 25),
    ).toBe(3);
    expect(listRowsCharged({ result: { links: [] } }, "links", 25)).toBe(0);
    expect(listRowsCharged({ result: {} }, "links", 25)).toBe(0);
  });
});

describe("backlinks pull cache and failed-call accounting", () => {
  it("charges 0 on a linking-domain cache hit and peeks without fetching", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({
        result: {
          linking_domains: [
            {
              site_metrics: { root_domain: "a.com", domain_authority: 10 },
              targeted_pages: 1,
            },
          ],
        },
      }),
    );
    const first = await fetchMozLinkingDomains(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    const second = await fetchMozLinkingDomains(
      "thankfulvibe.com",
      "token",
      deps(store, fetchFn),
    );
    expect(first.rowsCharged).toBe(1);
    expect(second.fromCache).toBe(true);
    expect(second.rowsCharged).toBe(0);
    expect(store.monthRowsUsed(month)).toBe(1);
    const peeked = await peekMozSection(
      store,
      "linking_domains",
      "thankfulvibe.com",
      now(),
    );
    expect(peeked?.pulledAt).toBe(first.pulledAt);
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("does not cache or count a failed link list call", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () =>
      jsonOk({ jsonrpc: "2.0", error: { code: -32000, message: "nope" } }),
    );
    await expect(
      fetchMozLinks("thankfulvibe.com", "token", deps(store, fetchFn)),
    ).rejects.toThrow(/JSON-RPC error/);
    expect(await store.get(mozCacheKey("links", query, month))).toBeNull();
    expect(store.monthRowsUsed(month)).toBe(0);
  });

  it("does not increment or cache on HTTP failure for anchors", async () => {
    const store = memoryMozStore();
    const fetchFn = vi.fn(async () => new Response("fail", { status: 500 }));
    await expect(
      fetchMozAnchors("thankfulvibe.com", "token", deps(store, fetchFn)),
    ).rejects.toThrow(/HTTP 500/);
    expect(store.monthRowsUsed(month)).toBe(0);
    expect(store.entries).toHaveLength(0);
  });

  it("charges gained and lost separately and leaves a successful cache when the other fails", async () => {
    const store = memoryMozStore();
    const gainedFn = vi.fn(async () =>
      jsonOk({
        result: {
          gained_linking_domains: [
            {
              site_metrics: { root_domain: "new.example" },
              date_gained: "2026-11-20",
            },
          ],
        },
      }),
    );
    const gained = await fetchMozGainedDomains(
      "thankfulvibe.com",
      "token",
      deps(store, gainedFn),
    );
    expect(gained.rowsCharged).toBe(1);
    const lostFn = vi.fn(async () => new Response("fail", { status: 503 }));
    await expect(
      fetchMozLostDomains("thankfulvibe.com", "token", deps(store, lostFn)),
    ).rejects.toThrow(/HTTP 503/);
    expect(store.monthRowsUsed(month)).toBe(1);
    expect(await store.get(mozCacheKey("gained", query, month))).not.toBeNull();
    expect(await store.get(mozCacheKey("lost", query, month))).toBeNull();
  });

  it("sends documented methods, filters, sort, list limit, and a UUID id distinct from the cache key", async () => {
    const store = memoryMozStore();
    const captured: { rpc?: ReturnType<typeof readRpc> } = {};
    await fetchMozLinks(
      "thankfulvibe.com",
      "token",
      deps(store, async (_url, init) => {
        captured.rpc = readRpc(init);
        return jsonOk({ result: { links: [{}, {}] } });
      }),
    );
    const request = captured.rpc;
    if (!request) throw new Error("missing rpc");
    expect(request.method).toBe(MOZ_METHOD_LINKS);
    expect(MOZ_JSONRPC_ID_PATTERN.test(request.id)).toBe(true);
    expect(request.id).not.toBe(mozCacheKey("links", query, month));
    expect(request.params).toEqual({
      data: {
        site_query: { query, scope: "domain" },
        options: {
          sort: MOZ_LIST_SORT,
          filters: [...MOZ_LIST_FILTERS],
          scope: MOZ_LINK_LIST_SCOPE,
        },
        offset: { limit: MOZ_LIST_LIMIT },
      },
    });
    expect(store.monthRowsUsed(month)).toBe(2);
    expect(MOZ_METHOD_LINKING_DOMAINS).toBe("data.site.linking-domain.list");
    expect(MOZ_METHOD_GAINED).toBe(
      "data.site.linking-domain.filter.recently-gained",
    );
    expect(MOZ_METHOD_LOST).toBe(
      "data.site.linking-domain.filter.recently-lost",
    );
    expect(MOZ_METHOD_ANCHORS).toBe("data.site.anchor-text.list");
    expect(MOZ_ROW_COST.links).toBe(25);
  });
});
