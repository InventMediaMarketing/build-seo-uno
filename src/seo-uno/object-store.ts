// seo.uno fork: object storage with a Workers KV fallback.
//
// R2 activation on a free Cloudflare account needs a payment method on file.
// When the deployment has no R2 binding, object storage (the DataForSEO
// response cache, site-audit Lighthouse payloads, AI visibility exports) is
// served from the KV namespace instead, under the key prefix below.
//
// KV limits that differ from R2: 25 MiB per value, list returns at most 1,000
// keys per page, and metadata is capped at 1,024 bytes. Upstream code only
// swaps `env.R2` for `objectStore()`; everything else lives here.
import { env } from "cloudflare:workers";

const KV_PREFIX = "seo-uno-obj/";

/** The object metadata upstream code reads. */
export interface StoredObjectInfo {
  readonly key: string;
  readonly customMetadata?: Record<string, string>;
  readonly httpMetadata?: R2HTTPMetadata;
}

/** An object with its body (what `get` returns). */
export interface StoredObjectBody extends StoredObjectInfo {
  readonly body: ReadableStream;
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}

export type StoredObjectsList =
  | { objects: StoredObjectInfo[]; truncated: false }
  | { objects: StoredObjectInfo[]; truncated: true; cursor: string };

export type StoredObjectValue =
  | ReadableStream
  | ArrayBuffer
  | ArrayBufferView
  | string
  | Blob
  | null;

export interface StoredObjectPutOptions {
  httpMetadata?: R2HTTPMetadata | Headers;
  customMetadata?: Record<string, string>;
  /** R2 conditional write. The KV fallback honours only `if-none-match: *`. */
  onlyIf?: R2Conditional | Headers;
}

export interface StoredObjectListOptions {
  limit?: number;
  prefix?: string;
  cursor?: string;
  include?: ("httpMetadata" | "customMetadata")[];
}

/**
 * The subset of the R2 bucket API that Seo Uno uses. An R2Bucket satisfies it,
 * and so does the KV-backed stand-in below.
 */
export interface ObjectStore {
  get(key: string): Promise<StoredObjectBody | null>;
  put(
    key: string,
    value: StoredObjectValue,
    options?: StoredObjectPutOptions,
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: StoredObjectListOptions): Promise<StoredObjectsList>;
}

type StoredMetadata = {
  customMetadata?: Record<string, string>;
  httpMetadata?: R2HTTPMetadata;
};

class KvObjectBody implements StoredObjectBody {
  readonly key: string;
  readonly customMetadata?: Record<string, string>;
  readonly httpMetadata?: R2HTTPMetadata;
  private readonly data: ArrayBuffer;

  constructor(key: string, data: ArrayBuffer, meta: StoredMetadata | null) {
    this.key = key;
    this.data = data;
    this.customMetadata = meta?.customMetadata;
    this.httpMetadata = meta?.httpMetadata;
  }

  get body(): ReadableStream {
    return new Blob([this.data]).stream();
  }

  async arrayBuffer(): Promise<ArrayBuffer> {
    return this.data.slice(0);
  }

  async text(): Promise<string> {
    return new TextDecoder().decode(this.data);
  }
}

async function toArrayBuffer(value: StoredObjectValue): Promise<ArrayBuffer> {
  if (value === null) return new ArrayBuffer(0);
  if (typeof value === "string") {
    const encoded = new TextEncoder().encode(value);
    return encoded.buffer.slice(
      encoded.byteOffset,
      encoded.byteOffset + encoded.byteLength,
    );
  }
  if (value instanceof Blob) return value.arrayBuffer();
  if (value instanceof ArrayBuffer) return value;
  if (ArrayBuffer.isView(value)) {
    const copy = new Uint8Array(value.byteLength);
    copy.set(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return copy.buffer;
  }
  return new Response(value).arrayBuffer();
}

const kvKey = (key: string) => `${KV_PREFIX}${key}`;

function isIfNoneMatchStar(onlyIf: R2Conditional | Headers | undefined) {
  if (!onlyIf) return false;
  if (onlyIf instanceof Headers) {
    return onlyIf.get("if-none-match")?.trim() === "*";
  }
  return onlyIf.etagDoesNotMatch === "*";
}

function createKvObjectStore(kv: KVNamespace): ObjectStore {
  return {
    async get(key) {
      const { value, metadata } = await kv.getWithMetadata<StoredMetadata>(
        kvKey(key),
        "arrayBuffer",
      );
      if (value === null) return null;
      return new KvObjectBody(key, value, metadata);
    },
    async put(key, value, options) {
      if (isIfNoneMatchStar(options?.onlyIf)) {
        const existing = await kv.getWithMetadata(kvKey(key), "arrayBuffer");
        if (existing.value !== null) return null;
      }
      const bytes = await toArrayBuffer(value);
      const httpMetadata =
        options?.httpMetadata instanceof Headers
          ? undefined
          : options?.httpMetadata;
      const metadata: StoredMetadata = {
        ...(options?.customMetadata
          ? { customMetadata: options.customMetadata }
          : {}),
        ...(httpMetadata
          ? {
              httpMetadata: {
                ...httpMetadata,
                // Dates don't survive KV's JSON metadata round trip.
                cacheExpiry: undefined,
              },
            }
          : {}),
      };
      await kv.put(kvKey(key), bytes, { metadata });
      return new KvObjectBody(key, bytes, metadata);
    },
    async delete(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      await Promise.all(list.map((key) => kv.delete(kvKey(key))));
    },
    async list(options) {
      const page = await kv.list<StoredMetadata>({
        prefix: kvKey(options?.prefix ?? ""),
        cursor: options?.cursor,
        limit: options?.limit,
      });
      const objects = page.keys.map(
        (entry) =>
          new KvObjectBody(
            entry.name.slice(KV_PREFIX.length),
            new ArrayBuffer(0),
            entry.metadata ?? null,
          ),
      );
      return page.list_complete
        ? { objects, truncated: false }
        : { objects, truncated: true, cursor: page.cursor };
    },
  };
}

let cachedKvStore: ObjectStore | null = null;

/**
 * The deployment's object store: the R2 bucket when bound, otherwise a
 * KV-backed stand-in (no R2 on this account without a payment method).
 */
export function objectStore(): ObjectStore {
  const r2 = (env as { R2?: R2Bucket }).R2;
  if (r2) return r2;
  if (!cachedKvStore) cachedKvStore = createKvObjectStore(env.KV);
  return cachedKvStore;
}
