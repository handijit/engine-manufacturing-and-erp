import type { Row } from "@handijitcom/data";
import type { WriteEvent } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";

/**
 * Why a stored row may not change any more (a closed cash day, an approved period), or null: by
 * its table's name.
 */
type RowLocks = Readonly<Record<string, (row: Row) => string | null>>;

/** The engine's own locks. An accounting period's is `createPeriodLockGuard` of `access`. */
const ROW_LOCKS: RowLocks = Object.freeze({});

/**
 * Runs before every write of the open file, the undo's and the import's among them: a locked row
 * is not changed, removed or brought back, whoever writes.
 */
const createWriteLock =
  (locks: RowLocks) =>
  ({ previous, table }: WriteEvent): void => {
    const why =
      previous === null ? null : (locks[table.name]?.(previous) ?? null);
    if (why !== null) throw new EngineError(why, "PERIOD_LOCKED");
  };

export type { RowLocks };
export { createWriteLock, ROW_LOCKS };
