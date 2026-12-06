import { MOZ_LOCALE } from "@/seo-uno/moz";

export const MOZ_KEYWORD_ENGINE = "google";
export const MOZ_KEYWORD_DEVICE = "desktop";

export function normalizeMozKeyword(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

export function mozKeywordTarget(keyword: string): string {
  return `${normalizeMozKeyword(keyword)}|${MOZ_LOCALE}|${MOZ_KEYWORD_DEVICE}|${MOZ_KEYWORD_ENGINE}`;
}

export function mozKeywordSerpQuery(keyword: string) {
  return {
    keyword: normalizeMozKeyword(keyword),
    locale: MOZ_LOCALE,
    device: MOZ_KEYWORD_DEVICE,
    engine: MOZ_KEYWORD_ENGINE,
    vicinity: "",
  };
}
