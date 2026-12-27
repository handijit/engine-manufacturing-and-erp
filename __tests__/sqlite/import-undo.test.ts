// An import taken back asks of each record what "Sil" asks: one that is used stays, and says why.
import {
  ALL_RECORDS,
  isImported,
} from "@handijitcom/engine-manufacturing-and-erp";
import { describe, expect, it, vi } from "vitest";

import { minute, ONE, tableShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const TODAY = "2026-12-22";
type World = ReturnType<typeof tableShop>;
type Case = {
  readonly mapping: Readonly<Record<string, number>>;
  readonly rows: readonly (readonly unknown[])[];
  /** Each way a record of the file is named by another one. */
  readonly uses: Readonly<Record<string, (world: World, id: string) => void>>;
};

const fault = ({ screw, shop }: World, values: object): Row =>
  shop.save("quality.nonconformity", {
    origin: "customer",
    product: screw.id,
    quantity: ONE,
    description: "Eğri",
    ...values,
  });
/** The mounting of an order sent to a firm. */
const sendOut = (
  { detail, event, order, shop }: World,
  contact: string
): Row => {
  const { id } = order(5);
  shop.call("workorders.release", { order: id, reason: "Deneme" });
  event(id, 1, "start", { at: minute(0) });
  event(id, 1, "good", { quantity: 5, at: minute(10) });
  event(id, 1, "finish", { at: minute(10) });
  return shop.call<Row>("outsourcing.send", {
    operation: detail(id).operations[1]?.id,
    contact,
    quantity: 5 * ONE,
    sentOn: TODAY,
  });
};
const ordered = ({ shop, table }: World, contact: string): Row =>
  shop.save("orders.order", {
    contact,
    date: TODAY,
    due_on: "2027-01-15",
    lines: [{ product: table.id, quantity: ONE }],
  });
const machine = (shop: Shop, workcenter: string): Row =>
  shop.save("equipment.equipment", { name: "Testere", workcenter });
const breakdown = (shop: Shop, equipment: string, person?: string): Row =>
  shop.save("equipment.breakdown", {
    equipment,
    description: "Isınıyor",
    reported_at: "2026-12-22T08:00:00.000Z",
    ...(person === undefined ? {} : { reported_by: person }),
  });
const task = (shop: Shop, owner: string): Row =>
  shop.save("quality.action", {
    subject: "Çap kaçıyor",
    owner,
    due_on: "2026-12-24",
  });
const works = ({ event, order, shop }: World, employee: string): string => {
  const { id } = order(5);
  shop.call("workorders.release", { order: id, reason: "Deneme" });
  event(id, 1, "start", { employee, at: minute(0) });
  return id;
};
const recipeOf = (shop: Shop, product: string, part: string): void => {
  shop.recipe({
    product,
    components: [{ product: part, quantity: ONE }],
    operations: [],
  });
};

/** Every record a file brings in, and what names one of its rows by the time it is taken back. */
const CASES: Readonly<Record<string, Case>> = {
  "party.contact": {
    mapping: { name: 0, kind: 1 },
    rows: [
      ["Kullanılan", "Fason firması"],
      ["Boş", "Fason firması"],
    ],
    uses: {
      "an order": ordered,
      "an outsourced operation": sendOut,
      "a nonconformity": (world, contact) => fault(world, { contact }),
    },
  },
  "staff.employee": {
    mapping: { name: 0 },
    rows: [["Kullanılan"], ["Boş"]],
    uses: {
      "a line of production": works,
      "a control": ({ shop }, id) => {
        const { store } = shop.engine;
        const plan = shop.save("quality.plan", {
          name: "Kontrol",
          product: shop.product().id,
          points: [{ name: "Yüzey", kind: "attribute" }],
        });
        store("inspection").insert({
          code: "KK-1",
          code_key: "KK-1",
          opened_at: "2026-12-22T09:00:00.000Z",
          plan_id: plan.id,
          source_type: "test",
          source_id: "x",
          inspector_id: id,
        } as never);
      },
      "a corrective action": ({ shop }, id) => task(shop, id),
      "a breakdown": ({ cut, shop }, id) =>
        breakdown(shop, machine(shop, cut.id).id, id),
    },
  },
  "catalog.product": {
    mapping: { name: 0, type: 1, opening_stock: 2 },
    rows: [
      ["Kullanılan", "Hammadde", 5],
      ["Boş", "Hammadde", 5],
    ],
    uses: {
      "a recipe": ({ shop }, id) =>
        recipeOf(shop, shop.product({ type: "finished" }).id, id),
      "an order": ({ shop }, id) =>
        shop.save("purchasing.order", {
          contact: shop.firm("Çelik A.Ş.", "supplier").id,
          date: TODAY,
          due_on: "2027-01-15",
          lines: [{ product: id, quantity: ONE }],
        }),
      "a control plan": ({ shop }, id) =>
        shop.save("quality.plan", {
          name: "Kontrol",
          product: id,
          points: [{ name: "Yüzey", kind: "attribute" }],
        }),
      "a nonconformity": (world, id) => fault(world, { product: id }),
    },
  },
  "bom.workcenter": {
    mapping: { name: 0 },
    rows: [["Kullanılan"], ["Boş"]],
    uses: {
      "a machine": ({ shop }, id) => machine(shop, id),
      "a recipe": ({ screw, shop }, id) =>
        shop.save("bom.bom", {
          product: shop.product({ type: "finished" }).id,
          valid_from: TODAY,
          components: [{ product: screw.id, quantity: ONE }],
          operations: [{ name: "Kesim", workcenter: id, unit_seconds: 60 }],
        }),
    },
  },
  "equipment.equipment": {
    mapping: { name: 0, workcenter: 1 },
    rows: [
      ["Kullanılan", "Kesim"],
      ["Boş", "Kesim"],
    ],
    uses: { "a breakdown": ({ shop }, id) => breakdown(shop, id) },
  },
  "workorders.order": {
    mapping: { product: 0, planned_qty: 1, note: 2 },
    rows: [
      ["Masa", 5, "Kullanılan"],
      ["Masa", 5, "Boş"],
    ],
    uses: {
      "its own start": ({ shop }, id) =>
        shop.call("workorders.release", { order: id, reason: "Deneme" }),
    },
  },
};

describe("an import taken back", () => {
  it("is tried here for every record a file brings in", () => {
    expect(
      ALL_RECORDS.filter(isImported)
        .map(({ channel }) => channel)
        .sort()
    ).toEqual(Object.keys(CASES).sort());
  });

  it.each(
    Object.entries(CASES).flatMap(([channel, { uses }]) =>
      Object.keys(uses).map((use) => [channel, use] as const)
    )
  )("leaves a %s that %s names, and takes the other one", (channel, use) => {
    const world = tableShop();
    const { shop } = world;
    const { mapping, rows, uses } = CASES[channel] as Case;
    const { batchId, report } = shop.call<{
      batchId: number;
      report: { rows: { id: string }[] };
    }>(`${channel}:import-commit`, { fileName: "liste.xlsx", mapping, rows });
    const [used, free] = report.rows.map(({ id }) => id) as [string, string];
    uses[use]!(world, used);
    expect(shop.answer(`${channel}:import-undo`, batchId)).toMatchObject({
      ok: true,
      done: 1,
      skipped: [{ reason: expect.stringMatching(/\S/u) }],
    });
    expect(shop.get(channel, used).id).toBe(used);
    expect(shop.refusal(`${channel}:get`, free)).toBe("NOT_FOUND");
  });
});

it("takes a product and a firm back, by Geri al and by Sil, once the draft that named them is removed", () => {
  const world = tableShop();
  const { shop } = world;
  /** A draft of the product and the firm, itself removed. */
  const drafted = (product: string, contact: string): void => {
    const { id, version } = shop.save("purchasing.order", {
      contact,
      date: TODAY,
      due_on: "2027-01-15",
      lines: [{ product, quantity: ONE }],
    });
    shop.call("purchasing.order:remove", { id, version });
  };
  const bring = (channel: string, row: readonly string[], second: string) =>
    shop.call<{ batchId: number; report: { rows: { id: string }[] } }>(
      `${channel}:import-commit`,
      { fileName: "liste.xlsx", mapping: { name: 0, [second]: 1 }, rows: [row] }
    );
  const goods = bring("catalog.product", ["Sac", "Hammadde"], "type");
  const firm = bring("party.contact", ["Çelik A.Ş.", "Tedarikçi"], "kind");
  drafted(goods.report.rows[0]!.id, firm.report.rows[0]!.id);
  for (const [channel, { batchId }] of [
    ["catalog.product", goods],
    ["party.contact", firm],
  ] as const)
    expect(shop.answer(`${channel}:import-undo`, batchId)).toMatchObject({
      done: 1,
      skipped: [],
    });
  const product = shop.product();
  const supplier = shop.firm("Demir A.Ş.", "supplier");
  drafted(product.id, supplier.id);
  for (const [channel, { id }] of [
    ["catalog.product", product],
    ["party.contact", supplier],
  ] as const) {
    const { version } = shop.get(channel, id);
    shop.call(`${channel}:remove`, { id, version });
    expect(shop.refusal(`${channel}:get`, id)).toBe("NOT_FOUND");
  }
});

it("removes a station once the recipe, the order and the machine that named it are removed", () => {
  const { screw, shop } = tableShop();
  const station = shop.station({ name: "Boya" });
  const made = shop.product({ type: "finished" });
  const recipe = shop.recipe({
    product: made.id,
    components: [{ product: screw.id, quantity: ONE }],
    operations: [{ name: "Boya", workcenter: station.id, unit_seconds: 60 }],
  });
  const order = shop.save("workorders.order", {
    product: made.id,
    planned_qty: ONE,
  });
  const drop = (channel: string, id: string): void => {
    const { version } = shop.get(channel, id);
    shop.call(`${channel}:remove`, { id, version });
  };
  const saw = machine(shop, station.id);
  expect(shop.refusal("bom.workcenter:remove", station)).toBe("WRONG_STATUS");
  drop("workorders.order", order.id);
  drop("bom.bom", recipe.id);
  drop("equipment.equipment", saw.id);
  drop("bom.workcenter", station.id);
  expect(shop.refusal("bom.workcenter:get", station.id)).toBe("NOT_FOUND");
});

it("finds what names a record by an index, however many papers there are", () => {
  const { shop } = tableShop();
  const { db } = shop.engine.data;
  const cards = [
    ["party.contact", shop.firm("Demir A.Ş.")],
    ["staff.employee", shop.save("staff.employee", { name: "Ali" })],
    ["catalog.product", shop.product()],
    ["bom.workcenter", shop.station()],
  ] as const;
  const asked = new Set<string>();
  const { prepare } = db;
  const watch = vi.spyOn(db, "prepare").mockImplementation((sql) => {
    if (sql.startsWith("SELECT 1 FROM")) asked.add(sql);
    return prepare.call(db, sql);
  });
  for (const [channel, { id, version }] of cards)
    shop.call(`${channel}:remove`, { id, version });
  watch.mockRestore();
  expect(asked.size).toBeGreaterThan(10);
  const scanned = [...asked].flatMap((sql) =>
    (
      db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all("x") as { detail: string }[]
    ).flatMap(({ detail }) => /^SCAN (\S+)/u.exec(detail)?.[1] ?? [])
  );
  // Only what a workshop has a few thousand of at most is read whole: its recipes with their lines
  // (l) and operations (p), its control plans, its breakdowns and its controls.
  expect(scanned.toSorted()).toEqual([
    "l",
    "manufacturing_recipe",
    "mfg_breakdown",
    "mfg_control_plan",
    "mfg_inspection",
    "p",
  ]);
});

it("opens what an older version left without its firm or its person, by the name they had", () => {
  const world = tableShop();
  const { cut, detail, shop } = world;
  const firm = shop.firm("Demir A.Ş.", "subcontractor");
  const buyer = shop.firm("Yıldız Mobilya");
  const supplier = shop.firm("Çelik A.Ş.", "supplier");
  const ali = shop.save("staff.employee", { name: "Ali Usta" });
  const order = ordered(world, buyer.id);
  const job = sendOut(world, firm.id);
  const bad = fault(world, { contact: supplier.id, origin: "supplier" });
  const action = task(shop, ali.id);
  const broken = breakdown(shop, machine(shop, cut.id).id, ali.id);
  const made = works(world, ali.id);
  const { db } = shop.engine.data;
  for (const table of ["employee_staff", "party_account", "party_contact"])
    db.prepare(
      `UPDATE ${table} SET deleted_at = '2026-12-22T09:00:00.000Z' WHERE deleted_at IS NULL`
    ).run();
  expect(shop.rows("party.contact")).toEqual([]);
  expect(shop.rows("staff.employee")).toEqual([]);

  expect(shop.get("orders.order", order.id)).toMatchObject({
    contact_name: "Yıldız Mobilya",
  });
  expect(shop.call("orders.progress", { order: order.id })).toHaveLength(1);
  expect(shop.get("outsourcing.job", job.id)).toMatchObject({
    vendor_name: "Demir A.Ş.",
  });
  shop.call("outsourcing.detail", { job: job.id });
  expect(shop.get("quality.nonconformity", bad.id)).toMatchObject({
    contact_name: "Çelik A.Ş.",
  });
  expect(shop.get("quality.action", action.id)).toMatchObject({
    owner_name: "Ali Usta",
  });
  expect(shop.get("equipment.breakdown", broken.id)).toMatchObject({
    equipment_name: "Testere",
  });
  expect(JSON.stringify(detail(made))).toContain("Ali Usta");
  // Nothing goes back to a supplier who is gone, and the refusal says so.
  expect(
    shop.refused("quality.nonconformity.decide", {
      nonconformity: bad.id,
      decision: "return_to_supplier",
      note: "Bakıldı",
    }).message
  ).toBe("Firma bulunamadı; silinmiş olabilir.");
});
