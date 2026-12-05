/**
 * Box-pulled Moz results were saved as already-mapped views, not raw JSON-RPC
 * payloads. Cache those exact views and read them back without inventing fields.
 */
export const MOZ_CACHED_VIEW = "__mozCachedView";

export type MozCachedView<T> = {
  __mozCachedView: true;
  kind: string;
  value: T;
};

export function mozCachedView<T>(kind: string, value: T): MozCachedView<T> {
  return { __mozCachedView: true, kind, value };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export function readMozCachedView(payload: unknown, kind: string): unknown {
  if (!isRecord(payload)) return null;
  if (payload[MOZ_CACHED_VIEW] !== true) return null;
  if (payload.kind !== kind || !("value" in payload)) return null;
  return payload.value;
}

export function isCachedMappedList<T extends { rows: unknown[] }>(
  value: unknown,
): value is T {
  return isRecord(value) && Array.isArray(value.rows);
}

export function isCachedRecord<T extends object>(value: unknown): value is T {
  return isRecord(value);
}
