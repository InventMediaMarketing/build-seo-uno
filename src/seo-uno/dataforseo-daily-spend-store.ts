/**
 * D1 (and in-memory) store for the DataForSEO UTC-day spend ledger.
 * Reservations are applied with a conditional update so concurrent
 * callers cannot push spent + reserved over the cap.
 */
import { isD1Binding, type MozD1Binding } from "@/seo-uno/moz-d1";
import { getWorkersEnv } from "@/server/lib/runtime-env";

export type DataforseoDayRow = {
  date: string;
  spentUsd: number;
  reservedUsd: number;
  requests: number;
  updatedAt: string;
};

export type DataforseoReserveInput = {
  date: string;
  estimateUsd: number;
  capUsd: number;
  id: string;
  now: Date;
};

export type DataforseoReserveResult =
  | { ok: true }
  | { ok: false; spentUsd: number; reservedUsd: number };

export type DataforseoDailySpendStore = {
  getDay(date: string): Promise<DataforseoDayRow | null>;
  reserve(input: DataforseoReserveInput): Promise<DataforseoReserveResult>;
  settle(input: {
    date: string;
    id: string;
    estimateUsd: number;
    actualUsd: number;
    now: Date;
  }): Promise<void>;
  rollback(input: {
    date: string;
    id: string;
    estimateUsd: number;
    now: Date;
  }): Promise<void>;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asNonNeg(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return value;
  }
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n) && n >= 0) return n;
  }
  return null;
}

function requireAmount(value: unknown, label: string): number {
  const n = asNonNeg(value);
  if (n === null) {
    throw new Error(
      `DataForSEO daily spend row could not be parsed (${label})`,
    );
  }
  return n;
}

export function parseDayRow(row: unknown): DataforseoDayRow {
  if (!isRecord(row)) {
    throw new Error("DataForSEO daily spend row could not be parsed (date)");
  }
  const date = typeof row.date === "string" && row.date ? row.date : null;
  const updatedAt =
    typeof row.updated_at === "string" && row.updated_at
      ? row.updated_at
      : typeof row.updatedAt === "string" && row.updatedAt
        ? row.updatedAt
        : null;
  if (!date || !updatedAt) {
    throw new Error("DataForSEO daily spend row could not be parsed (date)");
  }
  return {
    date,
    spentUsd: requireAmount(row.spent_usd ?? row.spentUsd, "spent_usd"),
    reservedUsd: requireAmount(
      row.reserved_usd ?? row.reservedUsd,
      "reserved_usd",
    ),
    requests: Math.floor(requireAmount(row.requests, "requests")),
    updatedAt,
  };
}

function money(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

function iso(now: Date): string {
  return now.toISOString();
}

/** In-memory store with a serialized write lock, used by unit tests. */
export function memoryDataforseoSpendStore(): DataforseoDailySpendStore & {
  days: Map<string, DataforseoDayRow>;
  reservations: Map<
    string,
    { date: string; estimateUsd: number; status: string }
  >;
} {
  const days = new Map<string, DataforseoDayRow>();
  const reservations = new Map<
    string,
    { date: string; estimateUsd: number; status: string }
  >();
  let chain: Promise<unknown> = Promise.resolve();
  function serialized<T>(fn: () => T | Promise<T>): Promise<T> {
    const run = chain.then(fn, fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  function ensureDay(date: string, now: Date): DataforseoDayRow {
    const existing = days.get(date);
    if (existing) return existing;
    const created: DataforseoDayRow = {
      date,
      spentUsd: 0,
      reservedUsd: 0,
      requests: 0,
      updatedAt: iso(now),
    };
    days.set(date, created);
    return created;
  }
  return {
    days,
    reservations,
    getDay: async (date) => days.get(date) ?? null,
    reserve: (input) =>
      serialized(() => {
        const day = ensureDay(input.date, input.now);
        const estimate = money(input.estimateUsd);
        if (day.spentUsd + day.reservedUsd + estimate > input.capUsd) {
          return {
            ok: false as const,
            spentUsd: day.spentUsd,
            reservedUsd: day.reservedUsd,
          };
        }
        day.reservedUsd = money(day.reservedUsd + estimate);
        day.updatedAt = iso(input.now);
        reservations.set(input.id, {
          date: input.date,
          estimateUsd: estimate,
          status: "reserved",
        });
        return { ok: true as const };
      }),
    settle: (input) =>
      serialized(() => {
        const reservation = reservations.get(input.id);
        if (!reservation || reservation.status !== "reserved") return;
        const day = ensureDay(input.date, input.now);
        day.reservedUsd = money(
          Math.max(0, day.reservedUsd - reservation.estimateUsd),
        );
        day.spentUsd = money(day.spentUsd + money(input.actualUsd));
        day.requests += 1;
        day.updatedAt = iso(input.now);
        reservation.status = "settled";
      }),
    rollback: (input) =>
      serialized(() => {
        const reservation = reservations.get(input.id);
        if (!reservation || reservation.status !== "reserved") return;
        const day = days.get(input.date);
        if (day) {
          day.reservedUsd = money(
            Math.max(0, day.reservedUsd - reservation.estimateUsd),
          );
          day.updatedAt = iso(input.now);
        }
        reservation.status = "rolled_back";
      }),
  };
}

function rowsChanged(result: unknown): number {
  if (typeof result !== "object" || result === null) return 0;
  if (!("meta" in result)) return 0;
  const meta = result.meta;
  if (typeof meta !== "object" || meta === null) return 0;
  if (!("changes" in meta)) return 0;
  const changes = meta.changes;
  return typeof changes === "number" && Number.isFinite(changes) ? changes : 0;
}

export function createD1DataforseoSpendStore(
  db: MozD1Binding,
): DataforseoDailySpendStore {
  return {
    async getDay(date) {
      const row = await db
        .prepare(
          "SELECT date, spent_usd, reserved_usd, requests, updated_at FROM dataforseo_daily_spend WHERE date = ?",
        )
        .bind(date)
        .first();
      if (!row) return null;
      return parseDayRow(row);
    },
    async reserve(input) {
      const estimate = money(input.estimateUsd);
      const nowIso = iso(input.now);
      await db
        .prepare(
          `INSERT INTO dataforseo_daily_spend (date, spent_usd, reserved_usd, requests, updated_at)
           VALUES (?, 0, 0, 0, ?)
           ON CONFLICT(date) DO NOTHING`,
        )
        .bind(input.date, nowIso)
        .run();
      const updated = await db
        .prepare(
          `UPDATE dataforseo_daily_spend
           SET reserved_usd = reserved_usd + ?, updated_at = ?
           WHERE date = ? AND spent_usd + reserved_usd + ? <= ?`,
        )
        .bind(estimate, nowIso, input.date, estimate, input.capUsd)
        .run();
      if (rowsChanged(updated) !== 1) {
        const day = await this.getDay(input.date);
        return {
          ok: false,
          spentUsd: day?.spentUsd ?? 0,
          reservedUsd: day?.reservedUsd ?? 0,
        };
      }
      await db
        .prepare(
          `INSERT INTO dataforseo_daily_reservations
           (id, date, estimate_usd, status, created_at, settled_at)
           VALUES (?, ?, ?, 'reserved', ?, NULL)`,
        )
        .bind(input.id, input.date, estimate, nowIso)
        .run();
      return { ok: true };
    },
    async settle(input) {
      const nowIso = iso(input.now);
      const reservation = await db
        .prepare(
          "SELECT status, estimate_usd FROM dataforseo_daily_reservations WHERE id = ?",
        )
        .bind(input.id)
        .first();
      if (!isRecord(reservation) || reservation.status !== "reserved") return;
      const estimate = money(
        requireAmount(reservation.estimate_usd, "estimate"),
      );
      const actual = money(input.actualUsd);
      await db
        .prepare(
          `UPDATE dataforseo_daily_spend
           SET reserved_usd = MAX(0, reserved_usd - ?),
               spent_usd = spent_usd + ?,
               requests = requests + 1,
               updated_at = ?
           WHERE date = ?`,
        )
        .bind(estimate, actual, nowIso, input.date)
        .run();
      await db
        .prepare(
          `UPDATE dataforseo_daily_reservations
           SET status = 'settled', settled_at = ?
           WHERE id = ? AND status = 'reserved'`,
        )
        .bind(nowIso, input.id)
        .run();
    },
    async rollback(input) {
      const nowIso = iso(input.now);
      const reservation = await db
        .prepare(
          "SELECT status, estimate_usd FROM dataforseo_daily_reservations WHERE id = ?",
        )
        .bind(input.id)
        .first();
      if (!isRecord(reservation) || reservation.status !== "reserved") return;
      const estimate = money(
        requireAmount(reservation.estimate_usd, "estimate"),
      );
      await db
        .prepare(
          `UPDATE dataforseo_daily_spend
           SET reserved_usd = MAX(0, reserved_usd - ?), updated_at = ?
           WHERE date = ?`,
        )
        .bind(estimate, nowIso, input.date)
        .run();
      await db
        .prepare(
          `UPDATE dataforseo_daily_reservations
           SET status = 'rolled_back', settled_at = ?
           WHERE id = ? AND status = 'reserved'`,
        )
        .bind(nowIso, input.id)
        .run();
    },
  };
}

export async function dataforseoSpendStoreFromEnv(): Promise<DataforseoDailySpendStore | null> {
  const workers = await getWorkersEnv();
  return isD1Binding(workers?.DB)
    ? createD1DataforseoSpendStore(workers.DB)
    : null;
}
