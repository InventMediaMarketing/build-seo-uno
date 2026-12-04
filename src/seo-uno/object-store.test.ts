import { beforeEach, describe, expect, it, vi } from "vitest";

type Entry = { value: ArrayBuffer; metadata: unknown };

// In-memory KV stand-in with metadata support.
const fake = vi.hoisted(() => {
  const data = new Map<string, Entry>();
  return {
    data,
    kv: {
      getWithMetadata(key: string) {
        const entry = data.get(key);
        return Promise.resolve(
          entry
            ? {
                value: entry.value,
                metadata: entry.metadata,
                cacheStatus: null,
              }
            : { value: null, metadata: null, cacheStatus: null },
        );
      },
      put(key: string, value: ArrayBuffer, options?: { metadata?: unknown }) {
        data.set(key, { value, metadata: options?.metadata ?? null });
        return Promise.resolve();
      },
      delete(key: string) {
        data.delete(key);
        return Promise.resolve();
      },
      list(options?: { prefix?: string }) {
        const prefix = options?.prefix ?? "";
        return Promise.resolve({
          list_complete: true,
          keys: [...data.entries()]
            .filter(([name]) => name.startsWith(prefix))
            .map(([name, entry]) => ({ name, metadata: entry.metadata })),
          cacheStatus: null,
        });
      },
    },
  };
});

vi.mock("cloudflare:workers", () => ({ env: { KV: fake.kv } }));

import { objectStore } from "./object-store";

describe("seo.uno object store (KV fallback, no R2 binding)", () => {
  beforeEach(() => fake.data.clear());

  it("round-trips text and custom metadata", async () => {
    await objectStore().put("site-audit/p/a.json", '{"ok":true}', {
      customMetadata: { expiresAt: "2099-01-01T00:00:00.000Z" },
    });
    const object = await objectStore().get("site-audit/p/a.json");
    expect(object).not.toBeNull();
    expect(await object?.text()).toBe('{"ok":true}');
    expect(object?.customMetadata?.expiresAt).toBe("2099-01-01T00:00:00.000Z");
    expect(fake.data.has("seo-uno-obj/site-audit/p/a.json")).toBe(true);
  });

  it("returns null for a missing key", async () => {
    expect(await objectStore().get("missing")).toBeNull();
  });

  it("lists by prefix with the prefix stripped and deletes keys", async () => {
    await objectStore().put("dataforseo-cache/a", "1");
    await objectStore().put("dataforseo-cache/b", "2");
    await objectStore().put("other/c", "3");
    const page = await objectStore().list({ prefix: "dataforseo-cache/" });
    const keys: string[] = page.objects.map((o) => o.key);
    expect(keys).toHaveLength(2);
    expect(keys).toContain("dataforseo-cache/a");
    expect(keys).toContain("dataforseo-cache/b");
    await objectStore().delete(["dataforseo-cache/a", "dataforseo-cache/b"]);
    const after = await objectStore().list({ prefix: "dataforseo-cache/" });
    expect(after.objects).toEqual([]);
  });

  it("honours if-none-match: * (write only when absent)", async () => {
    await objectStore().put("k", "first");
    const skipped = await objectStore().put("k", "second", {
      onlyIf: new Headers({ "if-none-match": "*" }),
    });
    expect(skipped).toBeNull();
    expect(await (await objectStore().get("k"))?.text()).toBe("first");
  });
});
