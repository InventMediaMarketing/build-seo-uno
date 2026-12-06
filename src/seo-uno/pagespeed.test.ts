import { describe, expect, it, vi } from "vitest";
import {
  PSI_ENDPOINT,
  PSI_PROVIDER,
  PSI_SOURCE,
  fetchPagespeed,
  isQuotaOrKeyError,
  normalizePsiUrl,
  parsePsiPayload,
  redactPsiRequestUrl,
  redactPsiText,
} from "./pagespeed";

const pulledAt = "2026-12-04T22:40:00.000Z";
const now = () => new Date(pulledAt);

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const samplePayload = {
  lighthouseResult: {
    categories: { performance: { score: 0.92 } },
    audits: {
      "largest-contentful-paint": { numericValue: 2100 },
      "cumulative-layout-shift": { numericValue: 0.04 },
      "interaction-to-next-paint": { numericValue: 180 },
      "first-contentful-paint": { numericValue: 900 },
      "total-blocking-time": { numericValue: 50 },
      "speed-index": { numericValue: 1500 },
    },
  },
  loadingExperience: {
    overall_category: "FAST",
    metrics: {
      LARGEST_CONTENTFUL_PAINT_MS: {
        percentile: 1800,
        category: "FAST",
      },
      CUMULATIVE_LAYOUT_SHIFT_SCORE: {
        percentile: 5,
        category: "FAST",
      },
    },
  },
  originLoadingExperience: {
    overall_category: "AVERAGE",
    metrics: {
      INTERACTION_TO_NEXT_PAINT: { percentile: 250, category: "AVERAGE" },
    },
  },
};

describe("normalizePsiUrl", () => {
  it("accepts a public https URL and adds https when the scheme is missing", () => {
    expect(normalizePsiUrl("https://thankfulvibe.com/")).toBe(
      "https://thankfulvibe.com/",
    );
    expect(normalizePsiUrl("thankfulvibe.com")).toBe(
      "https://thankfulvibe.com/",
    );
  });

  it("rejects empty, local, and credentialed URLs", () => {
    expect(normalizePsiUrl("")).toBeNull();
    expect(normalizePsiUrl("localhost")).toBeNull();
    expect(normalizePsiUrl("https://user:pass@example.com/")).toBeNull();
    expect(normalizePsiUrl("ftp://example.com")).toBeNull();
  });
});

describe("parsePsiPayload", () => {
  it("reads lab and field metrics without inventing missing ones", () => {
    const result = parsePsiPayload(
      samplePayload,
      "https://thankfulvibe.com/",
      "mobile",
      pulledAt,
    );
    expect(result).toMatchObject({
      ok: true,
      blocked: false,
      provider: PSI_PROVIDER,
      source: PSI_SOURCE,
      pulledAt,
      url: "https://thankfulvibe.com/",
      strategy: "mobile",
      lab: {
        performanceScore: 92,
        lcpMs: 2100,
        cls: 0.04,
        inpMs: 180,
        fcpMs: 900,
        tbtMs: 50,
        speedIndexMs: 1500,
      },
    });
    expect(result.ok && result.field?.overallCategory).toBe("FAST");
    expect(result.ok && result.originField?.overallCategory).toBe("AVERAGE");
  });

  it("returns null lab values when Lighthouse audits are absent", () => {
    const result = parsePsiPayload(
      {},
      "https://thankfulvibe.com/",
      "desktop",
      pulledAt,
    );
    expect(result.lab).toEqual({
      performanceScore: null,
      lcpMs: null,
      cls: null,
      inpMs: null,
      fcpMs: null,
      tbtMs: null,
      speedIndexMs: null,
    });
    expect(result.field).toBeNull();
    expect(result.originField).toBeNull();
  });
});

describe("isQuotaOrKeyError", () => {
  it("flags 429 and API-key / quota messages", () => {
    expect(isQuotaOrKeyError(429, "rate limit")).toBe(true);
    expect(isQuotaOrKeyError(403, "The request is missing an API key")).toBe(
      true,
    );
    expect(isQuotaOrKeyError(403, "Quota exceeded for quota metric")).toBe(
      true,
    );
    expect(isQuotaOrKeyError(500, "backend error")).toBe(false);
  });
});

describe("fetchPagespeed", () => {
  it("calls the keyless PSI endpoint and labels the pull", async () => {
    const fetchFn = vi.fn(async (input: string) => {
      const called = new URL(input);
      expect(called.origin + called.pathname).toBe(PSI_ENDPOINT);
      expect(called.searchParams.get("url")).toBe("https://thankfulvibe.com/");
      expect(called.searchParams.get("strategy")).toBe("mobile");
      expect(called.searchParams.get("category")).toBe("performance");
      expect(called.searchParams.has("key")).toBe(false);
      return jsonResponse(200, samplePayload);
    });
    const result = await fetchPagespeed("https://thankfulvibe.com/", "mobile", {
      fetch: fetchFn,
      now,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.pulledAt).toBe(pulledAt);
      expect(result.lab.lcpMs).toBe(2100);
      expect(result.field?.metrics[0]?.id).toBe("LARGEST_CONTENTFUL_PAINT_MS");
    }
  });

  it("returns a blocked result with the exact PSI error and no invented metrics", async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse(403, {
        error: {
          code: 403,
          message: "The request is missing a valid API key.",
          status: "PERMISSION_DENIED",
        },
      }),
    );
    const result = await fetchPagespeed(
      "https://thankfulvibe.com/",
      "desktop",
      {
        fetch: fetchFn,
        now,
      },
    );
    expect(result).toMatchObject({
      ok: false,
      blocked: true,
      lab: null,
      field: null,
      originField: null,
      status: 403,
      pulledAt,
    });
    if (result.ok) {
      throw new Error("expected a blocked PsiResult");
    }
    expect(result.reason).toContain("BLOCKED (key/quota)");
    expect(result.reason).toContain("The request is missing a valid API key.");
  });
});

describe("optional PSI_API_KEY", () => {
  it("appends key= when a key is present", async () => {
    const fetchFn = vi.fn(async (input: string) => {
      const called = new URL(input);
      expect(called.origin + called.pathname).toBe(PSI_ENDPOINT);
      expect(called.searchParams.get("key")).toBe("test-psi-key");
      expect(called.searchParams.get("url")).toBe("https://thankfulvibe.com/");
      expect(called.searchParams.get("strategy")).toBe("desktop");
      return jsonResponse(200, { lighthouseResult: { audits: {} } });
    });
    await fetchPagespeed("https://thankfulvibe.com/", "desktop", {
      fetch: fetchFn,
      now,
      apiKey: "test-psi-key",
    });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("stays keyless when the key is absent or blank", async () => {
    const fetchFn = vi.fn(async (input: string) => {
      const called = new URL(input);
      expect(called.searchParams.has("key")).toBe(false);
      return jsonResponse(200, { lighthouseResult: { audits: {} } });
    });
    await fetchPagespeed("https://thankfulvibe.com/", "mobile", {
      fetch: fetchFn,
      now,
    });
    await fetchPagespeed("https://thankfulvibe.com/", "mobile", {
      fetch: fetchFn,
      now,
      apiKey: "   ",
    });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("redacts the key in request URLs, error text, and thrown fetch messages", async () => {
    const raw =
      "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?url=https%3A%2F%2Fthankfulvibe.com%2F&strategy=mobile&category=performance&key=test-psi-key";
    expect(redactPsiRequestUrl(raw)).toContain("key=REDACTED");
    expect(redactPsiRequestUrl(raw)).not.toContain("test-psi-key");
    expect(redactPsiText(`failed: ${raw}`)).toContain("key=REDACTED");
    expect(redactPsiText(`failed: ${raw}`)).not.toContain("test-psi-key");

    const fetchFn = vi.fn(async (input: string) => {
      throw new Error(`getaddrinfo ENOTFOUND ${input}`);
    });
    const result = await fetchPagespeed("https://thankfulvibe.com/", "mobile", {
      fetch: fetchFn,
      now,
      apiKey: "test-psi-key",
    });
    if (result.ok) {
      throw new Error("expected a blocked PsiResult");
    }
    expect(result.reason).toContain("key=REDACTED");
    expect(result.reason).not.toContain("test-psi-key");
    expect(JSON.stringify(result)).not.toContain("test-psi-key");
  });
});
