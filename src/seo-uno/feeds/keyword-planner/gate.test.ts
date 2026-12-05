import { beforeEach, describe, expect, it } from "vitest";
import {
  KEYWORD_PLANNER_DEFAULT_CUSTOMER_ID,
  NOT_CONNECTED_FLAG,
  NOT_CONNECTED_OAUTH,
  NOT_CONNECTED_REFRESH_TOKEN,
  NOT_CONNECTED_WAITING_FOR_BASIC,
  evaluateKeywordPlannerStatus,
  normalizeCustomerId,
  readKeywordPlannerEnv,
} from "./config";
import { resetRateLimiterForTests } from "./client";
import {
  getKeywordIdeas,
  getKeywordMetrics,
  getKeywordPlannerStatus,
} from "./service";
import {
  ENV_FULL,
  ENV_OBJ,
  blockLiveFetch,
  fakeGoogle,
  reader,
} from "./test-support";

// Not-connected path. Mocked only; no live Google call.
beforeEach(() => {
  resetRateLimiterForTests();
  blockLiveFetch();
});

describe("not-connected gate", () => {
  it("is waiting for Basic access by default and lists every blocker", () => {
    const status = evaluateKeywordPlannerStatus({
      ...ENV_OBJ,
      liveEnabled: false,
      basicAccessConfirmed: false,
      clientId: null,
      clientSecret: null,
      refreshToken: null,
    });
    expect(status.connected).toBe(false);
    expect(status.reason).toBe(NOT_CONNECTED_WAITING_FOR_BASIC);
    expect(status.reasons.map((r) => r.message)).toEqual([
      NOT_CONNECTED_WAITING_FOR_BASIC,
      NOT_CONNECTED_OAUTH,
      NOT_CONNECTED_REFRESH_TOKEN,
      NOT_CONNECTED_FLAG,
    ]);
  });

  it("needs Basic confirmed, secrets AND the explicit flag", () => {
    expect(evaluateKeywordPlannerStatus(ENV_OBJ).connected).toBe(true);
    const code = (patch: Partial<typeof ENV_OBJ>) =>
      evaluateKeywordPlannerStatus({ ...ENV_OBJ, ...patch }).reason_code;
    expect(code({ liveEnabled: false })).toBe("feed_disabled");
    expect(code({ basicAccessConfirmed: false })).toBe(
      "waiting_for_basic_access",
    );
    expect(code({ refreshToken: null })).toBe("refresh_token_missing");
    expect(code({ clientSecret: null })).toBe("oauth_not_configured");
  });

  it("reads env with the 916-024-2749 default; no developer token needed", async () => {
    const env = await readKeywordPlannerEnv(reader(ENV_FULL));
    expect(env.customerId).toBe(KEYWORD_PLANNER_DEFAULT_CUSTOMER_ID);
    expect(env.developerToken).toBeNull();
    expect(normalizeCustomerId("916-024-2749")).toBe("9160242749");
    expect(normalizeCustomerId("12345")).toBeNull();
  });

  it("makes NO network call from ideas or metrics when not connected", async () => {
    const f = fakeGoogle([() => ({ json: {} })]);
    const deps = { readEnv: reader({}), fetchImpl: f.fetchImpl };
    const ideas = await getKeywordIdeas(
      { seed: { keywords: ["shirt"] } },
      deps,
    );
    const metrics = await getKeywordMetrics({ keywords: ["shirt"] }, deps);
    for (const r of [ideas, metrics]) {
      expect(r.connected).toBe(false);
      if (!r.connected) {
        expect(r.reason).toBe(NOT_CONNECTED_WAITING_FOR_BASIC);
        expect(r.rows).toEqual([]);
        expect(r.pulled_at).toBeNull();
      }
    }
    expect(f.calls).toHaveLength(0);
  });

  it("stays not-connected with the flag on but Basic not confirmed", async () => {
    const f = fakeGoogle([() => ({ json: {} })]);
    const r = await getKeywordIdeas(
      { seed: { keywords: ["shirt"] } },
      {
        readEnv: reader({ ...ENV_FULL, GOOGLE_ADS_BASIC_ACCESS_CONFIRMED: "" }),
        fetchImpl: f.fetchImpl,
      },
    );
    expect(r.connected).toBe(false);
    expect(f.calls).toHaveLength(0);
  });

  it("status makes no network call and reports the documented limits", async () => {
    const status = await getKeywordPlannerStatus({ readEnv: reader({}) });
    expect(status.connected).toBe(false);
    expect(status.limits).toEqual({
      requests_per_second_per_customer: 1,
      basic_daily_operations: 15_000,
      cache_ttl_days: 30,
    });
  });
});
