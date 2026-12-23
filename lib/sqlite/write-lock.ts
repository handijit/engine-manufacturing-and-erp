import type { Row } from "@handijitcom/data";
import type { WriteEvent } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";

/**
 * Why a stored row may not change any more (a completed control), or null: by
 * its table's name.
 */
type RowLocks = Readonly<Record<string, (row: Row) => string | null>>;

/** A control is what somebody saw on a day: once it is complete nobody writes over it. */
const measured = (row: Row): string | null =>
  row["completed_at"] === null
    ? null
    : "Tamamlanan kontrol değişmez. Gerekiyorsa yeni kontrol açın.";

/** The engine's own locks. */
const ROW_LOCKS: RowLocks = Object.freeze({
  mfg_inspection: measured,
  mfg_inspection_value: measured,
});

/**
 * Runs before every write of the open file, the undo's and the import's among them: a locked row
 * is not changed, removed or brought back, whoever writes.
 */
const createWriteLock =
  (locks: RowLocks) =>
  ({ previous, table }: WriteEvent): void => {
    const why =
      previous === null ? null : (locks[table.name]?.(previous) ?? null);
    if (why !== null) throw new EngineError(why, "DOCUMENT_FINAL");
  };

export type { RowLocks };
export { createWriteLock, ROW_LOCKS };
