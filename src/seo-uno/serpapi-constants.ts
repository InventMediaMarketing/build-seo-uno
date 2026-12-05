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
