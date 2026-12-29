// A workshop's years written straight into its file: the engine would take hours for half a million
// events. What the engine wrote for one job is copied whole, table by table, with ids, codes and
// days of its own, so a new table or column needs nothing here. The change journal is left out.
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { SQLInputValue } from "node:sqlite";

type Line = Record<string, SQLInputValue>;

/** Kept by triggers, or by the program for itself; a day's stock is one row whatever moved it. */
const NOT_COPIED = /journal|^data_|_fts|_search_row$|^sqlite_|^stock_daily$/;
/** Days the jobs are spread over. */
const DAYS = 1_000;
const DAY_MS = 86_400_000;
/** Rows of one transaction: the log beside the file is emptied after each, and stays small. */
const BATCH = 50_000;

const open = (directory: string): DatabaseSync =>
  new DatabaseSync(join(directory, "data", "data.sqlite"));

/** The rows of every table, by the text they are read as. */
const rowsOf = (directory: string): Map<string, Map<string, Line>> => {
  const db = open(directory);
  const names = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND sql NOT LIKE 'CREATE VIRTUAL%'"
    )
    .all() as { name: string }[];
  const found = new Map(
    names
      .filter(({ name }) => !NOT_COPIED.test(name))
      .map(({ name }) => [
        name,
        new Map(
          (db.prepare(`SELECT * FROM "${name}"`).all() as Line[]).map((row) => [
            JSON.stringify(row),
            row,
          ])
        ),
      ])
  );
  db.close();
  return found;
};

/**
 * Copies what `job` wrote anew `copies` times. A row it only changed (a total, a balance without a
 * lot) stays as the job left it.
 */
const multiply = (
  directory: string,
  copies: number,
  job: () => void
): number => {
  const before = rowsOf(directory);
  job();
  const db = open(directory);
  db.exec(
    "PRAGMA synchronous = OFF; PRAGMA foreign_keys = OFF; PRAGMA temp_store = MEMORY"
  );
  const fresh: { table: string; rows: Line[] }[] = [];
  const names = new Set<string>();
  for (const [table, rows] of rowsOf(directory)) {
    const known = before.get(table) as Map<string, Line>;
    const keys = (
      db.prepare(`PRAGMA table_info("${table}")`).all() as {
        name: string;
        pk: number;
      }[]
    ).filter(({ pk }) => pk > 0);
    const keyOf = (row: Line): string =>
      keys.map(({ name }) => String(row[name])).join("\n");
    const were = new Set([...known.values()].map(keyOf));
    const added = [...rows.values()].filter((row) => !were.has(keyOf(row)));
    if (added.length > 0) fresh.push({ table, rows: added });
    for (const row of added)
      for (const column of ["id", "code", "number", "lot_no"]) {
        const value = row[column];
        if (typeof value === "string" && value !== "") names.add(value);
      }
  }
  // Every name in any letter case, the longest first: `L-0012` before `L-001`.
  const every = [...names].flatMap((name) => [name, name.toLowerCase()]);
  const found = new RegExp(
    [...new Set(every)].sort((a, b) => b.length - a.length).join("|"),
    "g"
  );
  const DATED = /\b(\d{4}-\d{2}-\d{2})(?=T|$)/g;
  const renamed = (name: string, copy: number): string =>
    name.length === 36
      ? `${name.slice(0, 28)}${(copy + 1).toString(16).padStart(8, "0")}`
      : `${name}${name === name.toLowerCase() ? "x" : "X"}${String(copy)}`;
  let written = 0;
  db.exec("BEGIN");
  for (const { rows, table } of fresh) {
    const columns = Object.keys(rows[0] as Line);
    const insert = db.prepare(
      `INSERT INTO "${table}" (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`
    );
    for (let copy = 0; copy < copies; copy += 1) {
      const back = (copy % DAYS) * DAY_MS;
      for (const row of rows) {
        insert.run(
          ...columns.map((column) => {
            const value = row[column] as SQLInputValue;
            return typeof value !== "string"
              ? value
              : value
                  .replace(found, (name) => renamed(name, copy))
                  .replace(DATED, (day) =>
                    new Date(Date.parse(day) - back).toISOString().slice(0, 10)
                  );
          })
        );
        written += 1;
        if (written % BATCH === 0)
          db.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE); BEGIN");
      }
    }
  }
  db.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  return written;
};

export { multiply };
