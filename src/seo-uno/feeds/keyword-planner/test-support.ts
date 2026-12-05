// Shared fakes for the Keyword Planner tests. Mocked v26 JSON only: nothing
// here (or in the tests) can reach Google. `blockLiveFetch` replaces the global
// fetch so any accidental fallback to it fails the test.
import { vi } from "vitest";
import { GOOGLE_ADS_BASE_URL, type KeywordPlannerEnv } from "./config";

export const ENV_FULL: Record<string, string> = {
  KEYWORD_PLANNER_LIVE_ENABLED: "true",
  GOOGLE_ADS_BASIC_ACCESS_CONFIRMED: "true",
  GOOGLE_CLIENT_ID: "test-client-id",
  GOOGLE_CLIENT_SECRET: "test-client-secret",
  GOOGLE_ADS_REFRESH_TOKEN: "test-refresh-token",
};

export const ENV_OBJ: KeywordPlannerEnv = {
  liveEnabled: true,
  basicAccessConfirmed: true,
  clientId: "test-client-id",
  clientSecret: "test-client-secret",
  refreshToken: "test-refresh-token",
  customerId: "9160242749",
  loginCustomerId: null,
  developerToken: null,
};

export const reader =
  (vars: Record<string, string>) =>
  async (name: string): Promise<string | undefined> =>
    vars[name];

export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("expected an object");
  }
  return Object.fromEntries(Object.entries(value));
}

export function blockLiveFetch() {
  vi.stubGlobal("fetch", () => {
    throw new Error("live network call blocked in tests");
  });
}

export type Call = {
  url: string;
  init?: RequestInit;
  body: Record<string, unknown>;
  headers: Record<string, string>;
};

type Reply = { status?: number; json: unknown };

/** Fake Google: OAuth token endpoint plus a queue of Ads API replies. */
export function fakeGoogle(replies: Array<() => Reply>) {
  const calls: Call[] = [];
  let adsIndex = 0;
  const fetchImpl = async (url: string, init?: RequestInit) => {
    const raw = typeof init?.body === "string" ? init.body : "";
    const body = raw.startsWith("{") ? asRecord(JSON.parse(raw)) : {};
    calls.push({
      url,
      init,
      body,
      headers: Object.fromEntries(Object.entries(init?.headers ?? {})),
    });
    if (url === "https://oauth2.googleapis.com/token") {
      return new Response(
        JSON.stringify({ access_token: "mock-access", expires_in: 3600 }),
      );
    }
    const reply = replies[Math.min(adsIndex, replies.length - 1)]();
    adsIndex += 1;
    return new Response(JSON.stringify(reply.json), {
      status: reply.status ?? 200,
      headers: { "request-id": "req-123" },
    });
  };
  return {
    fetchImpl,
    calls,
    ads: () => calls.filter((c) => c.url.startsWith(GOOGLE_ADS_BASE_URL)),
  };
}

export function clock(start = Date.parse("2026-12-04T22:00:00Z")) {
  let t = start;
  return {
    now: () => new Date(t),
    sleep: async (ms: number) => {
      t += ms;
    },
    advance: (ms: number) => {
      t += ms;
    },
  };
}

export const noSleep = async () => {};

export const IDEAS_PAGE_1 = {
  results: [
    {
      text: "custom t shirts",
      closeVariants: ["custom tshirts"],
      keywordIdeaMetrics: {
        avgMonthlySearches: "135000",
        monthlySearchVolumes: [
          { year: "2026", month: "NOVEMBER", monthlySearches: "150000" },
        ],
        competition: "HIGH",
        competitionIndex: "88",
        lowTopOfPageBidMicros: "400000",
        highTopOfPageBidMicros: "2100000",
      },
    },
    // No metrics at all: must stay null, never 0 or an estimate.
    { text: "obscure phrase" },
  ],
  nextPageToken: "tok-2",
  totalSize: "3",
};

export const IDEAS_PAGE_2 = {
  results: [
    {
      text: "design your own shirt",
      keywordIdeaMetrics: {
        avgMonthlySearches: "9900",
        competition: "MEDIUM",
        competitionIndex: "55",
      },
    },
  ],
  totalSize: "3",
};
