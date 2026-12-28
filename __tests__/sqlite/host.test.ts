import {
  defineSectorModule,
  migrateModules,
} from "@handijitcom/engine-kit/sqlite";
import {
  ATTACHMENT_RECORDS_CHANNEL,
  FIRST_REASONS,
  MODULE_LIST,
  defineMfgProgram,
} from "@handijitcom/engine-manufacturing-and-erp";
import {
  MFG_MIGRATION_CHAIN,
  MFG_TABLES,
} from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { createTestWorld } from "@handijitcom/engine-manufacturing-and-erp/testing";
import type { TestWorldOptions } from "@handijitcom/engine-manufacturing-and-erp/testing";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, onTestFinished } from "vitest";

const open = (options: TestWorldOptions = {}) => {
  const world = createTestWorld(options);
  onTestFinished(world.close);
  return world;
};

describe("the migration chain", () => {
  it("makes every declared table and changes nothing the second time", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(db, MFG_MIGRATION_CHAIN);
    const made = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name GLOB 'mfg_*'"
      )
      .all()
      .map((row) => String(row["name"]));
    expect(made.sort()).toEqual(
      [...MFG_TABLES.map(({ name }) => name), "mfg_schema"].sort()
    );
    expect(
      migrateModules(db, MFG_MIGRATION_CHAIN).every(
        ({ from, to }) => from === to
      )
    ).toBe(true);
  });

  it("takes a published file on: an entry of goods had no scrap", () => {
    const db = new DatabaseSync(":memory:");
    migrateModules(
      db,
      MFG_MIGRATION_CHAIN.map((module) =>
        module.name === "mfg"
          ? { ...module, steps: module.steps.slice(0, 2) }
          : module
      )
    );
    db.exec("PRAGMA foreign_keys = OFF");
    db.exec(
      `INSERT INTO mfg_posting (id, version, created_at, updated_at, work_order_id, kind, at, note)
        VALUES ('${"p".repeat(36)}', 1, '', '', 'o', 'output', '2026-12-01T09:00:00.000Z', 'eski')`
    );
    db.exec(
      `INSERT INTO mfg_workcenter (id, version, created_at, updated_at, code, code_key, name, name_sort, hourly_rate, daily_minutes)
        VALUES ('${"w".repeat(36)}', 1, '', '', 'T', 't', 'Testere', 'testere', 0, 600)`
    );
    migrateModules(db, MFG_MIGRATION_CHAIN);
    expect(
      db
        .prepare("SELECT note, scrap_qty, scrap_reason_id FROM mfg_posting")
        .get()
    ).toEqual({ note: "eski", scrap_qty: 0, scrap_reason_id: null });
    // Asked nowhere any more, it stays in the file.
    expect(
      db.prepare("SELECT daily_minutes FROM mfg_workcenter").get()
    ).toEqual({ daily_minutes: 600 });
  });
});

describe("the data process", () => {
  it("asks for the first start once and keeps its answer over a restart", () => {
    const world = open();
    expect(world.call("shell.firstRun")).toMatchObject({
      due: true,
      company: { name: "Örnek İşletme" },
    });
    world.call("shell.firstRun.done");
    world.restart();
    expect(world.call("shell.firstRun")).toMatchObject({ due: false });
  });

  it("keeps a setting under its version", () => {
    const world = open();
    world.call("core.settings.save", { key: "shell.zoom", value: 2 });
    expect(world.call("core.settings.get", { keys: ["shell.zoom"] })).toEqual({
      "shell.zoom": { value: 2, version: 1 },
    });
    expect(
      world.refusal("core.settings.save", {
        key: "shell.zoom",
        value: 3,
        version: 7,
      })
    ).toBe("VERSION_CONFLICT");
  });

  it("keeps a locked row, even from the undo", () => {
    let undo = (): unknown => undefined;
    const world = open({
      sector: {
        locks: {
          mfg_setting: (row) =>
            row["value_json"] === '"kapandı"' ? "Bu kayıt kilitli." : null,
        },
        operations: (engine) => {
          ({ undo } = engine.undo);
          return {};
        },
      },
    });
    const save = (value: string, version?: number) =>
      world.call("core.settings.save", {
        key: "sample.note",
        value,
        ...(version === undefined ? {} : { version }),
      });
    save("açık");
    save("kapandı", 1);
    expect(() => undo()).toThrow("Bu kayıt kilitli.");
    expect(
      world.refusal("core.settings.save", {
        key: "sample.note",
        value: "başka",
        version: 2,
      })
    ).toBe("DOCUMENT_FINAL");
    expect(world.call("core.settings.get", { keys: ["sample.note"] })).toEqual({
      "sample.note": { value: "kapandı", version: 2 },
    });
  });

  it("loads and removes the sector's sample", () => {
    const world = open({
      sector: {
        sample: (call) => {
          call("core.settings.save", { key: "sample.note", value: "örnek" });
        },
      },
    });
    const note = (): unknown =>
      world.call<Record<string, { value: unknown }>>("core.settings.get", {
        keys: ["sample.note"],
      })["sample.note"]?.value;
    // A setting is no record: it is not counted, and goes with the sample all the same.
    expect(world.call("sample.load")).toEqual({ rows: 0 });
    expect(note()).toBe("örnek");
    world.call("sample.clear");
    expect(note()).toBeNull();
    expect(open().call("sample.load")).toEqual({ rows: 0 });
  });

  it("answers the reports, the search and the transfer", () => {
    const world = open({ now: () => Date.parse("2026-12-22T09:00:00Z") });
    expect(world.call("dashboard.report.list")).toBeInstanceOf(Array);
    expect(world.call("shell.search", { text: "yok" })).toEqual([]);
    expect(world.call("transfer.export.tables")).toBeInstanceOf(Array);
    expect(
      world.refusal("outputs.render", { output: "yok", record: "1" })
    ).toBe("NOT_FOUND");
    expect(world.refusal("outputs.merge", { items: [] })).toBe("INVALID");
    expect(
      world.refusal("outputs.merge", {
        items: [{ output: "yok", record: "1" }],
      })
    ).toBe("NOT_FOUND");
  });

  it("throws a refusal with its fields: a test that fails says why", () => {
    const world = open();
    expect(() => world.call("outputs.merge", { items: [] })).toThrow(
      /^outputs\.merge: .+ items: .+/
    );
    const broken = open({
      sector: { sample: (call) => call("outputs.merge", { items: [] }) },
    });
    // Which step of the sample stopped it.
    expect(() => broken.call("sample.load")).toThrow(/"outputs\.merge"/);
  });

  it("refuses the operations of a module the program lacks", () => {
    const world = open({
      program: defineMfgProgram({
        id: "az",
        name: "Az",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) => !["attachments", "dashboard"].includes(module)
        ),
      }),
    });
    expect(world.refusal("dashboard.report.list")).toBe("ENGINE_MODULE_OFF");
    expect(() => world.call(ATTACHMENT_RECORDS_CHANNEL, {})).toThrow(
      "Unknown channel"
    );
  });

  it("takes a sector's tables and operations", () => {
    const world = open({
      sector: {
        modules: [
          defineSectorModule("deneme", {
            tables: [],
            steps: ["CREATE TABLE paket_deneme_not (id TEXT PRIMARY KEY);"],
          }),
        ],
        operations: ({ clock }) => ({ "sector.today": () => clock.today() }),
      },
    });
    expect(world.call("sector.today")).toMatch(/^\d{4}-\d\d-\d\d$/);
    expect(world.read("SELECT id FROM paket_deneme_not")).toEqual([]);
  });

  it("never keeps an empty message text", () => {
    const world = open();
    const key = "messaging.text.deneme";
    expect(world.refusal("core.settings.save", { key, value: " " })).toBe(
      "INVALID"
    );
  });

  it("prints an output under the company's letterhead", () => {
    const world = open({
      company: "Demir Ticaret",
      sector: {
        operations: ({ outputs }) => {
          outputs.register({
            code: "deneme",
            layouts: {
              A5: {
                key: "deneme",
                name: "Deneme",
                kind: "receipt",
                paper: "A5",
                source: "{{> letterhead}}<p>{{note}}</p>",
              },
            },
            title: () => "Deneme",
            data: (record, company) => ({
              company,
              document: { title: "DENEME", subtitle: "" },
              note: `Kayıt ${record}`,
            }),
          });
          return {
            "sector.saved": () => ({ ok: true, row: { id: "7" } }),
            "sector.none": () => null,
            "sector.count": () => ({ ok: true, rows: 2 }),
          };
        },
      },
    });
    const { html } = world.call<{ html: string }>("outputs.render", {
      output: "deneme",
      record: "12",
    });
    expect(html).toContain("Demir Ticaret");
    expect(html).toContain("Kayıt 12");
    // A record's save answers its row, a value of its own is answered as it is.
    expect(world.call("sector.saved")).toEqual({ id: "7" });
    expect(world.call("sector.none")).toBeNull();
    expect(world.call("sector.count")).toEqual({ ok: true, rows: 2 });
    expect(world.refusal("sector.none")).toBeUndefined();
  });

  it("says why a file does not open", () => {
    const broken = defineSectorModule("deneme", {
      tables: [],
      steps: ["BU SQL DEĞİL"],
    });
    expect(() => createTestWorld({ sector: { modules: [broken] } })).toThrow();
  });

  it("throws a fault with its code", () => {
    const world = open();
    expect(() => world.call("no.such.operation")).toThrow();
    world.call("core.settings.save", { key: "a", value: 1 });
    expect(() =>
      world.call("core.settings.save", { key: "a", value: 1, version: 9 })
    ).toThrow(/core\.settings\.save/);
  });
});

describe("Geri al", () => {
  it("names the last step and takes it back, until there is none", () => {
    const world = open();
    expect(world.call("core.undo.peek")).toBeNull();
    expect(world.refusal("core.undo")).toBe("NOT_FOUND");
    world.call("shopfloor.reason:save", { kind: "scrap", name: "Çizik" });
    const { label, step } = world.call<{ label: string; step: number }>(
      "core.undo.peek"
    );
    // A message offers its own write: after another one it takes nothing back.
    expect(world.refusal("core.undo", { step: step - 1 })).toBe("WRONG_STATUS");
    expect(world.call("core.undo", { step })).toEqual({ label });
    expect(
      world.call<{ total: number }>("shopfloor.reason:list", {}).total
    ).toBe(FIRST_REASONS.length);
  });

  it("does not bring back a reason of a new file that was removed", () => {
    const world = open();
    const { rows } = world.call<{ rows: { id: string; version: number }[] }>(
      "shopfloor.reason:list",
      { limit: 1 }
    );
    const [{ id, version }] = rows as [(typeof rows)[number]];
    world.call("shopfloor.reason:remove", { id, version });
    world.restart();
    expect(
      world.call<{ total: number }>("shopfloor.reason:list", {}).total
    ).toBe(FIRST_REASONS.length - 1);
  });
});
