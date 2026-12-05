import { beforeEach, describe, expect, it } from "vitest";
import { resetRateLimiterForTests } from "./client";
import { NOT_CONNECTED_WAITING_FOR_BASIC } from "./config";
import { handleFeedsRequest } from "./http";
import {
  ENV_FULL,
  IDEAS_PAGE_1,
  asRecord,
  blockLiveFetch,
  fakeGoogle,
  noSleep,
  reader,
} from "./test-support";

beforeEach(() => {
  resetRateLimiterForTests();
  blockLiveFetch();
});

const authOk = async () => ({});
const req = (method: string, body?: unknown) =>
  new Request("https://app.seo.uno/api/v1/feeds/keyword-planner", {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const bodyOf = async (res: Response) => asRecord(await res.json());

describe("REST /api/v1/feeds/keyword-planner", () => {
  it("returns 200 not-connected with a reason and no rows", async () => {
    const f = fakeGoogle([() => ({ json: {} })]);
    const res = await handleFeedsRequest(
      req("POST", { keywords: ["tee"] }),
      "ideas",
      {
        authenticate: authOk,
        service: { readEnv: reader({}), fetchImpl: f.fetchImpl },
      },
    );
    expect(res.status).toBe(200);
    expect(await bodyOf(res)).toMatchObject({
      connected: false,
      reason: NOT_CONNECTED_WAITING_FOR_BASIC,
      rows: [],
      provider: "Google Ads API (Keyword Planner)",
    });
    expect(f.calls).toHaveLength(0);
  });

  it("lists the feed and its status", async () => {
    const deps = { authenticate: authOk, service: { readEnv: reader({}) } };
    const list = await bodyOf(
      await handleFeedsRequest(req("GET"), "list", deps),
    );
    expect(list.feeds).toMatchObject([
      { id: "keyword-planner", connected: false },
    ]);
    const status = await bodyOf(
      await handleFeedsRequest(req("GET"), "status", deps),
    );
    expect(status.reason).toBe(NOT_CONNECTED_WAITING_FOR_BASIC);
  });

  it("returns rows with source/provider/pulled_at when connected", async () => {
    const f = fakeGoogle([() => ({ json: IDEAS_PAGE_1 })]);
    const res = await handleFeedsRequest(
      req("POST", { keywords: ["tee"], pageSize: 2 }),
      "ideas",
      {
        authenticate: authOk,
        service: {
          readEnv: reader(ENV_FULL),
          fetchImpl: f.fetchImpl,
          sleep: noSleep,
          now: () => new Date("2026-12-04T22:00:00Z"),
        },
      },
    );
    const body = await bodyOf(res);
    expect(body).toMatchObject({ connected: true, next_page_token: "tok-2" });
    const rows = Array.isArray(body.rows) ? body.rows : [];
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      const r = asRecord(row);
      expect(typeof r.source).toBe("string");
      expect(typeof r.provider).toBe("string");
      expect(r.pulled_at).toBe("2026-12-04T22:00:00.000Z");
    }
  });

  it("401 when unauthenticated, 400 on bad input, 405 on wrong method", async () => {
    const denied = await handleFeedsRequest(req("GET"), "status", {
      authenticate: async () => {
        throw new Error("nope");
      },
      service: { readEnv: reader({}) },
    });
    expect(denied.status).toBe(401);
    const service = { readEnv: reader({}) };
    const bad = await handleFeedsRequest(req("POST", {}), "ideas", {
      authenticate: authOk,
      service,
    });
    expect(bad.status).toBe(400);
    const wrong = await handleFeedsRequest(req("GET"), "ideas", {
      authenticate: authOk,
      service,
    });
    expect(wrong.status).toBe(405);
  });

  it("maps RESOURCE_EXHAUSTED to 429 with Retry-After", async () => {
    const f = fakeGoogle([
      () => ({
        status: 429,
        json: { error: { status: "RESOURCE_EXHAUSTED", message: "slow down" } },
      }),
    ]);
    const limited = await handleFeedsRequest(
      req("POST", { keywords: ["a"] }),
      "metrics",
      {
        authenticate: authOk,
        service: {
          readEnv: reader(ENV_FULL),
          fetchImpl: f.fetchImpl,
          sleep: noSleep,
        },
      },
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Retry-After")).toBe("1");
  });

  it("never echoes secret values", async () => {
    const f = fakeGoogle([() => ({ json: IDEAS_PAGE_1 })]);
    const res = await handleFeedsRequest(
      req("POST", { keywords: ["tee"] }),
      "ideas",
      {
        authenticate: authOk,
        service: {
          readEnv: reader({
            ...ENV_FULL,
            GOOGLE_ADS_DEVELOPER_TOKEN: "DUMMY-DEV-TOKEN",
          }),
          fetchImpl: f.fetchImpl,
          sleep: noSleep,
        },
      },
    );
    const text = await res.text();
    for (const secret of [
      "test-client-secret",
      "test-refresh-token",
      "mock-access",
      "DUMMY-DEV-TOKEN",
    ]) {
      expect(text).not.toContain(secret);
    }
  });
});
