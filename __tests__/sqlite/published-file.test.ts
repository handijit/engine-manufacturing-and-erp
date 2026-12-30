// A company's file as the published Üretim 1.0.1 left it opens with nothing lost. The fixture is the
// sample company, written by that release's own packages (engine 1.0.3) through its operations.
import { defineMfgProgram } from "@handijitcom/engine-manufacturing-and-erp";
import { createMfgDataHost } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { brotliDecompressSync } from "node:zlib";
import { expect, it, onTestFinished } from "vitest";

type Row = Record<string, unknown>;

const FIXTURE = resolve(
  import.meta.dirname,
  "../fixtures/uretim-1.0.1.sqlite.br"
);
/** What the engine writes about itself at a start, not the company's records. */
const OWN = /_schema$|_fts|^sqlite_/;

/** Every table's rows by its name, in one order. */
const readAll = (file: string): Map<string, Row[]> => {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    return new Map(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map(({ name }) => String(name))
        .filter((name) => !OWN.test(name))
        .map((name) => [
          name,
          db.prepare(`SELECT * FROM "${name}" ORDER BY 1, 2`).all() as Row[],
        ])
    );
  } finally {
    db.close();
  }
};

it("opens the file of Üretim 1.0.1 with every record", () => {
  const directory = mkdtempSync(join(tmpdir(), "engine-published-"));
  const data = join(directory, "data");
  mkdirSync(data);
  const file = join(data, "data.sqlite");
  writeFileSync(file, brotliDecompressSync(readFileSync(FIXTURE)));
  const before = readAll(file);
  expect([...before.values()].flat().length).toBeGreaterThan(1_000);
  const host = createMfgDataHost({
    program: defineMfgProgram({
      id: "test",
      name: "Test",
      glyph: "program-frame",
    }),
    stylesheet: "",
    now: () => Date.parse("2026-12-15T11:00:00+03:00"),
  });
  onTestFinished(() => {
    host.close();
    rmSync(directory, { recursive: true, force: true });
  });
  expect(
    host.answer(1, {
      type: "init",
      dataDirectory: data,
      backupDirectory: join(directory, "backups"),
    })
  ).toMatchObject({ ok: true });

  const after = readAll(file);
  const lost: string[] = [];
  for (const [table, rows] of before) {
    // A column a step adds is not of the old file; everything the old file said is said still.
    const said = Object.keys(rows[0] ?? {});
    const kept = new Set(
      (after.get(table) ?? []).map((row) =>
        JSON.stringify(said.map((column) => row[column]))
      )
    );
    for (const row of rows) {
      const text = JSON.stringify(Object.values(row));
      // The program's own papers nobody changed are written anew by a newer program.
      const isOwnPaper =
        table === "doctemplate_template" &&
        row["builtin"] === 1 &&
        row["version"] === 1;
      if (!isOwnPaper && !kept.has(text)) lost.push(`${table}: ${text}`);
    }
  }
  expect(lost).toEqual([]);
});
