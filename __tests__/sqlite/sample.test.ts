import { moduleTables } from "@handijitcom/engine-kit/sqlite";
import { auditSampleRemoval } from "@handijitcom/engine-kit/testing";
import {
  MFG_MIGRATION_CHAIN,
  WORKSHOP_SAMPLE,
} from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { OUTPUT, RECORDS } from "@handijitcom/engine-manufacturing-and-erp";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { TODAY } from "../support/workshop";

const open = (time = "12:00"): Shop =>
  openShop({
    sector: { sample: WORKSHOP_SAMPLE },
    now: () => Date.parse(`${TODAY}T${time}:00+03:00`),
  });
const loaded = (time?: string): Shop => {
  const shop = open(time);
  shop.call("sample.load");
  return shop;
};
const rows = (shop: Shop, channel: string, filters: object = {}): Row[] =>
  shop.rows(channel, { filters, limit: 200 });
/** How many records of a list stand in each of its states. */
const tally = (
  shop: Shop,
  channel: string,
  field: string
): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const row of rows(shop, channel)) {
    const state = String(row[field]);
    counts[state] = (counts[state] ?? 0) + 1;
  }
  return counts;
};
const by = (shop: Shop, channel: string, field: string, value: string): Row =>
  rows(shop, channel).find((row) => row[field] === value) as Row;

describe("the workshop's sample (engine document section 10)", () => {
  it("has something in every state of every list", () => {
    const shop = loaded();
    expect(tally(shop, "catalog.product", "type")).toEqual({
      raw: 18,
      consumable: 7,
      semi: 6,
      finished: 3,
    });
    expect(tally(shop, "workorders.order", "status")).toEqual({
      draft: 1,
      released: 1,
      in_progress: 2,
      completed: 1,
      closed: 6,
      cancelled: 1,
    });
    expect(tally(shop, "orders.order", "status")).toEqual({
      draft: 1,
      open: 2,
      in_production: 1,
      ready: 1,
      shipped: 2,
      cancelled: 1,
    });
    expect(tally(shop, "purchasing.order", "status")).toEqual({
      draft: 1,
      waiting: 1,
      partly: 1,
      received: 1,
    });
    expect(tally(shop, "outsourcing.job", "status")).toEqual({
      sent: 1,
      partly_returned: 1,
      returned: 2,
    });
    expect(tally(shop, "quality.inspection", "result")).toEqual({
      pending: 1,
      passed: 10,
      failed: 2,
    });
    expect(tally(shop, "quality.nonconformity", "decision")).toEqual({
      null: 1,
      rework: 1,
      return_to_supplier: 1,
    });
    expect(tally(shop, "quality.action", "status")).toEqual({
      open: 1,
      closed: 1,
    });
    expect(tally(shop, "equipment.equipment", "kind")).toEqual({
      machine: 5,
      mould: 2,
    });
    expect(tally(shop, "equipment.breakdown", "is_open")).toEqual({
      true: 1,
      false: 3,
    });
    expect(rows(shop, "stock.lot")).toHaveLength(41);
    expect(rows(shop, "staff.employee")).toHaveLength(6);
    expect(rows(shop, "bom.workcenter")).toHaveLength(5);
    expect(rows(shop, "quality.plan")).toHaveLength(3);
    expect(tally(shop, "trace.package", "status")).toEqual({
      open: 1,
      closed: 1,
      shipped: 3,
    });
  });

  it("shows an order made and shipped, one half made and one met from stock", () => {
    const shop = loaded();
    const orders = Object.fromEntries(
      rows(shop, "orders.order").map(
        ({ made_rate, number, shipped_rate, status }) => [
          number,
          { made_rate, shipped_rate, status },
        ]
      )
    );
    expect(orders).toMatchObject({
      SIP2026000000001: { made_rate: null, status: "shipped" },
      SIP2026000000002: {
        made_rate: 10_000,
        shipped_rate: 10_000,
        status: "shipped",
      },
      SIP2026000000005: { made_rate: 2666, status: "in_production" },
    });
  });

  it("follows a table from its timber to the customer", () => {
    const shop = loaded();
    const lot = by(shop, "stock.lot", "lot_no", "L-0020");
    const back = shop.call<{ nodes: { lotNo: string | null }[] }>(
      "trace.genealogy",
      { lot: lot["id"], direction: "back" }
    );
    // Its top and its legs, and the timber they were cut from.
    expect(back.nodes.map((node) => node.lotNo)).toEqual(
      expect.arrayContaining(["L-0013", "L-0014", "L-0001"])
    );
    const timber = by(shop, "stock.lot", "lot_no", "L-0001");
    const forward = shop.call<{ shipments: Row[] }>("trace.genealogy", {
      lot: timber["id"],
      direction: "forward",
    });
    expect(JSON.stringify(forward.shipments)).toContain("Kafe Çınar");
  });

  it.each(["00:30", "12:00", "23:30"])(
    "says one day for a shipment on every screen and on its paper, at %s",
    (time) => {
      const shop = loaded(time);
      const lot = by(shop, "stock.lot", "lot_no", "L-0020");
      const { shipments } = shop.call<{ shipments: Row[] }>("trace.genealogy", {
        lot: lot["id"],
        direction: "forward",
      });
      const moved = shop.call<{ rows: Row[] }>("stock.movements", {
        lot: lot["id"],
      }).rows;
      expect(shipments).toHaveLength(2);
      for (const { date, number, shipment } of shipments) {
        const row = by(shop, "orders.shipment", "number", number as string);
        expect(row["date"]).toBe(date);
        // The screen writes a movement's instant in the workshop's own time zone.
        const days = moved
          .filter((each) => JSON.stringify(each).includes(number as string))
          .map((each) =>
            new Date(each["at"] as string).toLocaleDateString("sv-SE", {
              timeZone: "Europe/Istanbul",
            })
          );
        expect(new Set(days)).toEqual(new Set([date]));
        const { html } = shop.call<{ html: string }>("outputs.render", {
          output: OUTPUT.deliveryNote,
          record: shipment,
          params: {},
        });
        expect(html).toContain((date as string).split("-").reverse().join("."));
      }
    }
  );

  it("gives today something made and each thing that waits", () => {
    const shop = loaded();
    const { produced, waiting } = shop.call<{
      produced: { name: string; quantity: number }[];
      waiting: { kind: string }[];
    }>("dashboard.today");
    expect(produced).toMatchObject([
      { name: "Dolap kapağı", quantity: 5 * ONE },
    ]);
    expect(waiting.map(({ kind }) => kind).toSorted()).toEqual([
      "dueMaintenance",
      "dueOrders",
      "faulty",
      "inspections",
      "lateActions",
      "lateOutsourcing",
      "nonconformities",
      "quarantined",
      "shortOrders",
    ]);
  });

  it("costs what such a workshop costs, near its standard", () => {
    const shop = loaded();
    for (const { id } of rows(shop, "workorders.order", {
      status: ["closed"],
    })) {
      const { cost } = shop.call<{
        cost: {
          actual: { total: number };
          difference: { total: number };
        };
      }>("workorders.detail", { order: id });
      expect(cost.actual.total).toBeGreaterThan(0);
      expect(Math.abs(cost.difference.total) / cost.actual.total).toBeLessThan(
        0.05
      );
    }
    for (const row of rows(shop, "catalog.product", { type: ["finished"] }))
      expect(Number(row["standard_cost"])).toBeLessThan(
        Number(row["sale_price"]) * 0.7
      );
  });

  it.each(["00:30", "07:00", "12:00", "23:30"])(
    "has nothing done later than %s, when it is loaded",
    (time) => {
      const shop = loaded(time);
      const now = Date.parse(`${TODAY}T${time}:00+03:00`);
      const names = (sql: string): string[] =>
        shop.read<{ name: string }>(sql).map(({ name }) => name);
      const ahead = names(
        "SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE '%\\_fts%' ESCAPE '\\'"
      ).flatMap((table) =>
        names(`PRAGMA table_info("${table}")`)
          .filter((column) => /(^|_)at$/u.test(column))
          .filter((column) =>
            shop
              .read<{ value: string }>(
                `SELECT "${column}" AS value FROM "${table}" WHERE "${column}" IS NOT NULL`
              )
              // The engine's clock is some milliseconds on with every step of a load.
              .some(({ value }) => Date.parse(value) > now + 60_000)
          )
          .map((column) => `${table}.${column}`)
      );
      expect(ahead).toEqual([]);
    }
  );
});

describe("the sample goes", () => {
  it("and the file is what it was before", () => {
    const shop = open();
    const { db } = shop.engine.data;
    /** Every row of every table but the journal, which forgets nothing. */
    const file = (): Record<string, unknown> =>
      Object.fromEntries(
        (
          db
            .prepare(
              "SELECT name FROM sqlite_schema WHERE type = 'table' AND name <> 'data_journal' AND name NOT LIKE '%fts%'"
            )
            .all() as { name: string }[]
        ).map(({ name }) => [
          name,
          db
            .prepare(`SELECT * FROM "${name}"`)
            .all()
            .map((row) => ({ ...(row as object), updated_at: null })),
        ])
      );
    const before = file();
    for (let round = 0; round < 2; round += 1) {
      shop.call("sample.load");
      shop.call("sample.clear");
      expect(file()).toEqual(before);
    }
  });

  /** What the workshop did with a sample record of its own accord: the records that stay. */
  const DEEDS: Readonly<
    Record<string, (shop: Shop) => (readonly [string, string, object?])[]>
  > = {
    "sold a sample product": (shop) => {
      const table = by(shop, "catalog.product", "name", "Meşe yemek masası");
      const own = shop.firm("Kendi Müşterim");
      const order = shop.save("orders.order", {
        contact: own.id,
        date: TODAY,
        due_on: TODAY,
        lines: [{ product: table.id, quantity: ONE }],
      });
      shop.call("orders.order.confirm", { order: order.id });
      return [
        ["orders.order", order.id],
        ["party.contact", own.id],
        ["catalog.product", table.id],
      ];
    },
    "took timber of a sample lot": (shop) => {
      const oak = by(shop, "catalog.product", "name", "Meşe kereste");
      const lot = rows(shop, "stock.lot", { product: [oak.id] }).find(
        (row) => Number(row["quantity"]) > 10 * ONE
      ) as Row;
      shop.call("stock.dispose", {
        product: oak.id,
        lot: lot.id,
        quantity: ONE,
        reason: "damaged",
      });
      return [
        ["catalog.product", oak.id],
        ["stock.lot", lot.id],
      ];
    },
    "worked on a sample order": (shop) => {
      const order = by(shop, "workorders.order", "status", "released");
      const { operations } = shop.call<{ operations: { id: string }[] }>(
        "workorders.detail",
        { order: order.id }
      );
      shop.call("shopfloor.event", {
        operation: operations[0]?.id,
        event: "start",
      });
      return [["workorders.order", order.id]];
    },
    "looked at a sample lot": (shop) => {
      const control = by(shop, "quality.inspection", "result", "pending");
      const points = shop.call<
        { point: number; sample: number; kind: string }[]
      >("quality.inspection.detail", { inspection: control.id });
      shop.call("quality.inspection.complete", {
        inspection: control.id,
        readings: points.map(({ kind, ...at }) => ({
          ...at,
          ...(kind === "measure" ? { value: 18 * ONE } : { ok: true }),
        })),
      });
      return [["quality.inspection", control.id]];
    },
    "wrote the breakdown of a sample machine": (shop) => {
      const booth = by(shop, "equipment.equipment", "name", "Boya kabini");
      const fault = shop.save("equipment.breakdown", {
        equipment: booth.id,
        description: "Fan dönmüyor",
      });
      const spare = by(
        shop,
        "equipment.equipment",
        "name",
        "Eski oturak kalıbı"
      );
      const crack = shop.save("equipment.breakdown", {
        equipment: spare.id,
        description: "Kenarı çatlak",
      });
      // What it had worked stays on its counter, though the work is gone.
      return [
        ["equipment.breakdown", fault.id],
        ["equipment.equipment", booth.id, { meter: booth["meter"] }],
        ["equipment.breakdown", crack.id],
        ["equipment.equipment", spare.id, { meter: spare["meter"] }],
      ];
    },
    "sent a sample box": (shop) => {
      const box = by(shop, "trace.package", "status", "closed");
      const own = shop.firm("Kendi Müşterim");
      const shipment = shop.call<Row>("orders.shipment.post", {
        contact: own.id,
        date: TODAY,
        packages: [box.id],
      });
      return [["orders.shipment", shipment.id]];
    },
    "wrote a recipe with sample goods": (shop) => {
      const oak = by(shop, "catalog.product", "name", "Meşe kereste");
      const station = by(shop, "bom.workcenter", "name", "Kesim");
      const shelf = shop.product({ name: "Raf", type: "finished" });
      const recipe = shop.recipe({
        product: shelf.id,
        components: [{ product: oak.id, quantity: ONE, operation: 1 }],
        operations: [{ name: "Kesim", workcenter: station.id }],
      });
      return [
        ["bom.bom", recipe.id],
        ["bom.workcenter", station.id],
        ["catalog.product", oak.id],
      ];
    },
    "opened a recall of a sample lot": (shop) => {
      const lot = by(shop, "stock.lot", "product_name", "Masa tablası");
      const recall = shop.call<Row>("trace.recall.open", {
        lot: lot.id,
        reason: "Tutkal açılıyor",
      });
      shop.call("trace.recall.blockAll", { recall: recall.id });
      return [
        ["trace.recall", recall.id],
        ["stock.lot", lot.id],
      ];
    },
  };

  it.each(Object.entries(DEEDS))(
    "whole but for what the workshop needs when it %s",
    (_deed, work) => {
      const shop = loaded();
      const kept = work(shop);
      expect(
        auditSampleRemoval({
          data: shop.engine.data,
          registry: moduleTables(MFG_MIGRATION_CHAIN),
          clear: () => shop.call("sample.clear"),
          // A recipe and a station stand without the orders made by them.
          holders: ["manufacturing_recipe", "mfg_workcenter"],
        })
      ).toEqual([]);
      expect(
        shop.engine.data.db.prepare("PRAGMA foreign_key_check").all()
      ).toEqual([]);
      for (const [channel, id, as] of kept)
        expect(shop.get(channel, id)).toMatchObject({ id, ...as });
      // Every page of what stayed opens.
      for (const { channel } of RECORDS as readonly { channel: string }[])
        for (const { id } of rows(shop, channel)) shop.get(channel, id);
      for (const { id } of rows(shop, "workorders.order"))
        shop.call("workorders.detail", { order: id });
      for (const { id } of rows(shop, "stock.lot"))
        shop.call("stock.lot.detail", { lot: id });
      shop.call("dashboard.today");
    }
  );
});
