import { getWorkersEnv } from "@/server/lib/runtime-env";
import type { MozCacheStore } from "@/seo-uno/moz";
import { createD1MozStore, isD1Binding } from "@/seo-uno/moz-d1";

export async function mozStore(): Promise<MozCacheStore | null> {
  const workers = await getWorkersEnv();
  return isD1Binding(workers?.DB) ? createD1MozStore(workers.DB) : null;
}

export const MOZ_STORE_MISSING =
  "Moz D1 store is not available in this environment. No live call was made.";
