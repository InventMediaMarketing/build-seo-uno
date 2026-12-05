/**
 * seo.uno P1: minimal Keywords Everywhere (KWE) adapter.
 *
 * Reads KEYWORDS_EVERYWHERE_API_KEY from the Worker env. With no key it makes
 * no network call and returns a "not connected" result. It never invents data:
 * every row comes from the KWE response, tagged with source, provider and the
 * time it was pulled.
 *
 * API: POST https://api.keywordseverywhere.com/v1/get_keyword_data
 *   Authorization: Bearer <key>
 *   form: dataSource=gkp, country=us, currency=usd, kw[]=<keyword> (max 100)
 */

import { boundGlobalFetch } from "@/seo-uno/bound-fetch";

export const KWE_PROVIDER = "Keywords Everywhere";
export const KWE_ENDPOINT =
  "https://api.keywordseverywhere.com/v1/get_keyword_data";
export const KWE_MAX_KEYWORDS = 100;
export const KWE_NOT_CONNECTED = "not connected: no Keywords Everywhere key";

export type KweKeywordRow = {
  keyword: string;
  /** Average monthly search volume, or null when KWE returns none. */
  volume: number | null;
  /** Cost per click in `currency`, or null when KWE returns none. */
  cpc: number | null;
  currency: string | null;
  /** 0..1 competition, or null. */
  competition: number | null;
};

export type KweResult =
  | {
      connected: false;
      reason: string;
      provider: typeof KWE_PROVIDER;
      source: string;
      pulledAt: null;
      rows: [];
    }
  | {
      connected: true;
      provider: typeof KWE_PROVIDER;
      /** Human-readable source of the numbers. */
      source: string;
      pulledAt: string;
      creditsConsumed: number | null;
      rows: KweKeywordRow[];
    };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export function normalizeKeywords(input: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of input) {
    const kw = raw.trim().toLowerCase();
    if (!kw || seen.has(kw)) continue;
    seen.add(kw);
    out.push(kw);
    if (out.length >= KWE_MAX_KEYWORDS) break;
  }
  return out;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseRows(payload: unknown): KweKeywordRow[] {
  if (!isRecord(payload)) return [];
  const data = payload.data;
  if (!Array.isArray(data)) return [];
  const rows: KweKeywordRow[] = [];
  for (const item of data) {
    if (!isRecord(item)) continue;
    const rec = item;
    if (typeof rec.keyword !== "string") continue;
    const cpc = isRecord(rec.cpc) ? rec.cpc : null;
    rows.push({
      keyword: rec.keyword,
      volume: toNumber(rec.vol),
      cpc: cpc ? toNumber(cpc.value) : null,
      currency: cpc && typeof cpc.currency === "string" ? cpc.currency : null,
      competition: toNumber(rec.competition),
    });
  }
  return rows;
}

export async function fetchKeywordsEverywhere(
  keywords: readonly string[],
  options: {
    apiKey?: string | null;
    fetchImpl?: FetchLike;
    now?: () => Date;
    country?: string;
  } = {},
): Promise<KweResult> {
  const apiKey = options.apiKey?.trim();
  if (!apiKey) {
    return {
      connected: false,
      reason: KWE_NOT_CONNECTED,
      provider: KWE_PROVIDER,
      source: KWE_ENDPOINT,
      pulledAt: null,
      rows: [],
    };
  }
  const list = normalizeKeywords(keywords);
  const now = options.now ?? (() => new Date());
  const doFetch = options.fetchImpl ?? boundGlobalFetch;
  if (list.length === 0) {
    return {
      connected: true,
      provider: KWE_PROVIDER,
      source: `${KWE_PROVIDER} (Google Keyword Planner data)`,
      pulledAt: now().toISOString(),
      creditsConsumed: 0,
      rows: [],
    };
  }
  const form = new URLSearchParams();
  form.set("dataSource", "gkp");
  form.set("country", options.country ?? "us");
  form.set("currency", "usd");
  for (const kw of list) form.append("kw[]", kw);

  const res = await doFetch(KWE_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: form.toString(),
  });
  if (!res.ok) {
    throw new Error(`Keywords Everywhere request failed (HTTP ${res.status})`);
  }
  const payload: unknown = await res.json();
  const credits = isRecord(payload) ? toNumber(payload.credits_consumed) : null;
  return {
    connected: true,
    provider: KWE_PROVIDER,
    source: `${KWE_PROVIDER} (Google Keyword Planner data)`,
    pulledAt: now().toISOString(),
    creditsConsumed: credits,
    rows: parseRows(payload),
  };
}
