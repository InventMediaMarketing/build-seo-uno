export const SERPAPI_PROVIDER = "SerpApi";
export const SERPAPI_SOURCE =
  "SerpApi Search API https://serpapi.com/search.json";
export const SERPAPI_ENDPOINT = "https://serpapi.com/search.json";
export const SERPAPI_MONTHLY_CAP_DEFAULT = 250;
export const SERPAPI_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const SERPAPI_ENGINES = [
  "google",
  "google_shopping",
  "amazon",
  "walmart",
  "ebay",
] as const;

export type SerpApiEngine = (typeof SERPAPI_ENGINES)[number];

/** Official SerpApi query parameter and location support per engine (docs, Dec 5 2026). */
export const SERPAPI_ENGINE_PARAMS: Record<
  SerpApiEngine,
  { queryParam: "q" | "k" | "query" | "_nkw"; supportsLocation: boolean }
> = {
  google: { queryParam: "q", supportsLocation: true },
  google_shopping: { queryParam: "q", supportsLocation: true },
  amazon: { queryParam: "k", supportsLocation: false },
  walmart: { queryParam: "query", supportsLocation: false },
  ebay: { queryParam: "_nkw", supportsLocation: false },
};

/** Builds engine/query/location params only. Callers add api_key separately. */
export function buildSerpApiSearchParams(input: {
  engine: SerpApiEngine;
  query: string;
  location: string;
}): URLSearchParams {
  const spec = SERPAPI_ENGINE_PARAMS[input.engine];
  const params = new URLSearchParams();
  params.set("engine", input.engine);
  params.set(spec.queryParam, input.query);
  if (spec.supportsLocation && input.location.trim()) {
    params.set("location", input.location.trim());
  }
  return params;
}
