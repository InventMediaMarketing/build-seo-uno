// seo.uno fork flags (Invent Media). New module: upstream files only import
// from here, so upstream merges stay small.
//
// Telemetry flag, default OFF. The Seo Uno self-host heartbeat (anonymous
// usage counts to Seo Uno's PostHog) is sent only when SEO_UNO_TELEMETRY_ENABLED
// is an explicit on value ("1", "true", "yes", "on"). Unset = no phone-home.
// The upstream opt-outs (OPENSEO_TELEMETRY_DISABLED, DO_NOT_TRACK) still win.

const ON_VALUES = ["1", "true", "yes", "on"];

export function isExplicitOn(value: string | undefined | null): boolean {
  if (!value) return false;
  return ON_VALUES.includes(value.trim().toLowerCase());
}

export function isSeoUnoTelemetryEnabled(
  value: string | undefined | null,
): boolean {
  return isExplicitOn(value);
}

/** Bing Webmaster + IndexNow feed. Default OFF until Giaco/Webby set keys. */
export function isBingIndexNowEnabled(
  value: string | undefined | null,
): boolean {
  return isExplicitOn(value);
}

/** Moz feed. Default OFF until MOZ_API_TOKEN exists and this flag is on. */
export function isMozEnabled(value: string | undefined | null): boolean {
  return isExplicitOn(value);
}

/** SerpApi Live SERP check. Default OFF until SERPAPI_API_KEY exists. */
export function isSerpApiEnabled(value: string | undefined | null): boolean {
  return isExplicitOn(value);
}

/** The exact user-facing state for DataForSEO-backed features with no key. */
export const DATAFORSEO_NOT_CONNECTED_MESSAGE =
  "not connected: no DataForSEO key";
