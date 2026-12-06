import {
  SERPAPI_PROVIDER,
  SERPAPI_SOURCE,
  type SerpApiEngine,
} from "./serpapi-constants";
import type { CommerceRow, SerpApiRow } from "./serpapi";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function provenance(pulledAt: string): {
  source: typeof SERPAPI_SOURCE;
  provider: typeof SERPAPI_PROVIDER;
  pulledAt: string;
} {
  return {
    source: SERPAPI_SOURCE,
    provider: SERPAPI_PROVIDER,
    pulledAt,
  };
}

export function parseGoogleRows(
  payload: unknown,
  pulledAt: string,
): SerpApiRow[] {
  if (!isRecord(payload)) return [];
  const rows: SerpApiRow[] = [];
  const organic = payload.organic_results;
  if (Array.isArray(organic)) {
    for (const item of organic) {
      if (!isRecord(item)) continue;
      rows.push({
        kind: "organic",
        position: asNumber(item.position),
        title: asString(item.title),
        link: asString(item.link),
        displayedLink: asString(item.displayed_link),
        snippet: asString(item.snippet),
        ...provenance(pulledAt),
      });
    }
  }
  const ai = payload.ai_overview;
  if (isRecord(ai)) {
    const text = Array.isArray(ai.text_blocks)
      ? (ai.text_blocks
          .filter(isRecord)
          .map((block) => asString(block.snippet) ?? asString(block.text))
          .find((value) => value !== null) ?? null)
      : (asString(ai.snippet) ?? asString(ai.title));
    rows.push({
      kind: "feature",
      feature: "ai_overview",
      title: asString(ai.title) ?? "AI Overview",
      snippet: text,
      link: asString(ai.link),
      ...provenance(pulledAt),
    });
  }
  const answer = payload.answer_box;
  if (isRecord(answer)) {
    rows.push({
      kind: "feature",
      feature: "featured_snippet",
      title: asString(answer.title),
      snippet:
        asString(answer.answer) ??
        asString(answer.snippet) ??
        asString(answer.snippet_highlighted_words),
      link: asString(answer.link),
      ...provenance(pulledAt),
    });
  }
  const paa = payload.related_questions;
  if (Array.isArray(paa)) {
    for (const item of paa) {
      if (!isRecord(item)) continue;
      rows.push({
        kind: "feature",
        feature: "people_also_ask",
        title: asString(item.question),
        snippet: asString(item.snippet),
        link: asString(item.link),
        ...provenance(pulledAt),
      });
    }
  }
  const local = payload.local_results;
  const places =
    isRecord(local) && Array.isArray(local.places)
      ? local.places
      : Array.isArray(local)
        ? local
        : [];
  for (const item of places) {
    if (!isRecord(item)) continue;
    rows.push({
      kind: "feature",
      feature: "local_pack",
      title: asString(item.title),
      snippet: asString(item.address) ?? asString(item.description),
      link: asString(item.link) ?? asString(item.website),
      ...provenance(pulledAt),
    });
  }
  return rows;
}

export function parseCommerceRows(
  engine: Exclude<SerpApiEngine, "google">,
  payload: unknown,
  pulledAt: string,
): CommerceRow[] {
  if (!isRecord(payload)) return [];
  const raw = Array.isArray(payload.shopping_results)
    ? payload.shopping_results
    : Array.isArray(payload.organic_results)
      ? payload.organic_results
      : [];
  const rows: CommerceRow[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const priceValue = item.price;
    const price =
      asString(priceValue) ??
      (isRecord(priceValue) ? asString(priceValue.raw) : null);
    rows.push({
      kind: "commerce",
      engine,
      position: asNumber(item.position),
      title: asString(item.title),
      link: asString(item.link),
      price,
      seller:
        asString(item.source) ??
        asString(item.seller) ??
        asString(item.store) ??
        asString(item.brand),
      ...provenance(pulledAt),
    });
  }
  return rows;
}

export function isCachedRow(value: unknown): value is SerpApiRow {
  if (!isRecord(value)) return false;
  return (
    (value.kind === "organic" ||
      value.kind === "feature" ||
      value.kind === "commerce") &&
    value.source === SERPAPI_SOURCE &&
    value.provider === SERPAPI_PROVIDER &&
    typeof value.pulledAt === "string"
  );
}
