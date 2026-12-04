// seo.uno fork flags (Invent Media). New module: upstream files only import
// from here, so upstream merges stay small.
//
// Telemetry flag, default OFF. The OpenSEO self-host heartbeat (anonymous
// usage counts to OpenSEO's PostHog) is sent only when SEO_UNO_TELEMETRY_ENABLED
// is an explicit on value ("1", "true", "yes", "on"). Unset = no phone-home.
// The upstream opt-outs (OPENSEO_TELEMETRY_DISABLED, DO_NOT_TRACK) still win.

const ON_VALUES = ["1", "true", "yes", "on"];

export function isSeoUnoTelemetryEnabled(
  value: string | undefined | null,
): boolean {
  if (!value) return false;
  return ON_VALUES.includes(value.trim().toLowerCase());
}

/** The exact user-facing state for DataForSEO-backed features with no key. */
export const DATAFORSEO_NOT_CONNECTED_MESSAGE =
  "not connected: no DataForSEO key";
