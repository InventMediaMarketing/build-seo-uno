/**
 * seo.uno PageSpeed Insights + CrUX adapter.
 *
 * GET to the PageSpeed Insights v5 API. Lab Lighthouse metrics come from
 * `lighthouseResult`; field CrUX Core Web Vitals, when Google has them,
 * come from the same response (`loadingExperience` and
 * `originLoadingExperience`). There is no separate CrUX endpoint; the
 * same optional `PSI_API_KEY` is used for both lab and field data.
 *
 * When a key is present it is sent as `key=`. When it is absent the call
 * stays keyless. Never invents a metric: missing audits or field records
 * are null. If Google rejects the call for a missing key or quota, the
 * result is blocked with the exact status and message. Request URLs that
 * contain the key are redacted in errors and must never be logged in full.
 */

import { boundGlobalFetch } from "@/seo-uno/bound-fetch";

export const PSI_PROVIDER = "PageSpeed Insights";
export const PSI_SOURCE =
  "Google PageSpeed Insights API v5 (lab Lighthouse + field CrUX)";
export const PSI_ENDPOINT =
  "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";

export const PSI_STRATEGIES = ["mobile", "desktop"] as const;
export type PsiStrategy = (typeof PSI_STRATEGIES)[number];

export type PsiLabMetrics = {
  performanceScore: number | null;
  lcpMs: number | null;
  cls: number | null;
  inpMs: number | null;
  fcpMs: number | null;
  tbtMs: number | null;
  speedIndexMs: number | null;
};

export type PsiFieldMetric = {
  id: string;
  percentile: number | null;
  category: string | null;
};

export type PsiFieldExperience = {
  overallCategory: string | null;
  metrics: PsiFieldMetric[];
};

export type PsiOk = {
  ok: true;
  blocked: false;
  provider: typeof PSI_PROVIDER;
  source: typeof PSI_SOURCE;
  pulledAt: string;
  url: string;
  strategy: PsiStrategy;
  lab: PsiLabMetrics;
  field: PsiFieldExperience | null;
  originField: PsiFieldExperience | null;
};

export type PsiBlocked = {
  ok: false;
  blocked: true;
  provider: typeof PSI_PROVIDER;
  source: typeof PSI_SOURCE;
  pulledAt: string;
  url: string;
  strategy: PsiStrategy;
  status: number | null;
  reason: string;
  lab: null;
  field: null;
  originField: null;
};

export type PsiResult = PsiOk | PsiBlocked;

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function normalizePsiUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    try {
      parsed = new URL(`https://${trimmed}`);
    } catch {
      return null;
    }
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.hostname === "localhost" || parsed.hostname.endsWith(".local")) {
    return null;
  }
  return parsed.toString();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function auditNumber(
  audits: Record<string, unknown> | undefined,
  id: string,
): number | null {
  if (!audits) return null;
  const audit = audits[id];
  if (!isRecord(audit)) return null;
  return toNumber(audit.numericValue);
}

function parseLab(payload: unknown): PsiLabMetrics {
  const empty: PsiLabMetrics = {
    performanceScore: null,
    lcpMs: null,
    cls: null,
    inpMs: null,
    fcpMs: null,
    tbtMs: null,
    speedIndexMs: null,
  };
  if (!isRecord(payload)) return empty;
  const lighthouse = isRecord(payload.lighthouseResult)
    ? payload.lighthouseResult
    : undefined;
  const auditsRaw = lighthouse?.audits;
  const audits = isRecord(auditsRaw) ? auditsRaw : undefined;
  const categories = isRecord(lighthouse?.categories)
    ? lighthouse.categories
    : undefined;
  const performance = isRecord(categories?.performance)
    ? categories.performance
    : undefined;
  const score = toNumber(performance?.score);
  return {
    performanceScore: score === null ? null : Math.round(score * 100),
    lcpMs: auditNumber(audits, "largest-contentful-paint"),
    cls: auditNumber(audits, "cumulative-layout-shift"),
    inpMs:
      auditNumber(audits, "interaction-to-next-paint") ??
      auditNumber(audits, "experimental-interaction-to-next-paint"),
    fcpMs: auditNumber(audits, "first-contentful-paint"),
    tbtMs: auditNumber(audits, "total-blocking-time"),
    speedIndexMs: auditNumber(audits, "speed-index"),
  };
}

function parseField(value: unknown): PsiFieldExperience | null {
  if (!isRecord(value)) return null;
  const metricsRaw = value.metrics;
  const metrics: PsiFieldMetric[] = [];
  if (isRecord(metricsRaw)) {
    for (const [id, raw] of Object.entries(metricsRaw)) {
      if (!isRecord(raw)) continue;
      metrics.push({
        id,
        percentile: toNumber(raw.percentile),
        category: typeof raw.category === "string" ? raw.category : null,
      });
    }
  }
  const overall =
    typeof value.overall_category === "string"
      ? value.overall_category
      : typeof value.overallCategory === "string"
        ? value.overallCategory
        : null;
  if (metrics.length === 0 && overall === null) return null;
  return { overallCategory: overall, metrics };
}

export function isQuotaOrKeyError(status: number, bodyText: string): boolean {
  if (status === 429) return true;
  const lower = bodyText.toLowerCase();
  if (status === 403 || status === 400 || status === 401) {
    return (
      lower.includes("quota") ||
      lower.includes("api key") ||
      lower.includes("api_key") ||
      lower.includes("daily limit") ||
      lower.includes("exceeded") ||
      lower.includes("forbidden")
    );
  }
  return lower.includes("quota") && lower.includes("api key");
}

function blocked(
  url: string,
  strategy: PsiStrategy,
  status: number | null,
  reason: string,
  pulledAt: string,
): PsiBlocked {
  return {
    ok: false,
    blocked: true,
    provider: PSI_PROVIDER,
    source: PSI_SOURCE,
    pulledAt,
    url,
    strategy,
    status,
    reason,
    lab: null,
    field: null,
    originField: null,
  };
}

export function parsePsiPayload(
  payload: unknown,
  url: string,
  strategy: PsiStrategy,
  pulledAt: string,
): PsiOk {
  const record = isRecord(payload) ? payload : {};
  return {
    ok: true,
    blocked: false,
    provider: PSI_PROVIDER,
    source: PSI_SOURCE,
    pulledAt,
    url,
    strategy,
    lab: parseLab(record),
    field: parseField(record.loadingExperience),
    originField: parseField(record.originLoadingExperience),
  };
}

export function redactPsiRequestUrl(raw: string): string {
  try {
    const parsed = new URL(raw);
    if (parsed.searchParams.has("key")) {
      parsed.searchParams.set("key", "REDACTED");
    }
    return parsed.toString();
  } catch {
    return raw.replace(/([?&]key=)[^&]*/gi, "$1REDACTED");
  }
}

export function redactPsiText(text: string): string {
  return text
    .replace(/https?:\/\/[^\s"'<>]*[?&]key=[^&\s"'<>]*/gi, (match) =>
      redactPsiRequestUrl(match),
    )
    .replace(/([?&]key=)[^&\s"'<>]*/gi, "$1REDACTED");
}

export async function fetchPagespeed(
  rawUrl: string,
  strategy: PsiStrategy,
  options: {
    fetch?: FetchLike;
    now?: () => Date;
    apiKey?: string | null;
  } = {},
): Promise<PsiResult> {
  const url = normalizePsiUrl(rawUrl);
  const pulledAt = (options.now ?? (() => new Date()))().toISOString();
  if (!url) {
    return blocked(
      rawUrl,
      strategy,
      null,
      "Invalid URL. Use a public http(s) address.",
      pulledAt,
    );
  }
  if (!PSI_STRATEGIES.includes(strategy)) {
    return blocked(
      url,
      strategy,
      null,
      `Unknown strategy: ${strategy}`,
      pulledAt,
    );
  }
  const endpoint = new URL(PSI_ENDPOINT);
  endpoint.searchParams.set("url", url);
  endpoint.searchParams.set("strategy", strategy);
  endpoint.searchParams.set("category", "performance");
  const apiKey = options.apiKey?.trim();
  if (apiKey) {
    endpoint.searchParams.set("key", apiKey);
  }

  const fetchFn = options.fetch ?? boundGlobalFetch;
  let response: Response;
  try {
    response = await fetchFn(endpoint.toString(), {
      method: "GET",
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    const rawMessage =
      error instanceof Error
        ? error.message
        : "Network error calling PageSpeed Insights";
    return blocked(url, strategy, null, redactPsiText(rawMessage), pulledAt);
  }

  const bodyText = await response.text();
  if (!response.ok) {
    let reason = `PageSpeed Insights HTTP ${response.status}`;
    try {
      const json: unknown = JSON.parse(bodyText);
      if (isRecord(json) && isRecord(json.error)) {
        const message =
          typeof json.error.message === "string" ? json.error.message : null;
        const statusText =
          typeof json.error.status === "string" ? json.error.status : null;
        reason = [reason, statusText, message].filter(Boolean).join(": ");
      } else if (bodyText.trim()) {
        reason = `${reason}: ${bodyText.slice(0, 300)}`;
      }
    } catch {
      if (bodyText.trim()) reason = `${reason}: ${bodyText.slice(0, 300)}`;
    }
    if (isQuotaOrKeyError(response.status, `${reason} ${bodyText}`)) {
      reason = `BLOCKED (key/quota): ${reason}`;
    }
    return blocked(
      url,
      strategy,
      response.status,
      redactPsiText(reason),
      pulledAt,
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(bodyText);
  } catch {
    return blocked(
      url,
      strategy,
      response.status,
      "PageSpeed Insights returned a non-JSON body",
      pulledAt,
    );
  }
  return parsePsiPayload(payload, url, strategy, pulledAt);
}
