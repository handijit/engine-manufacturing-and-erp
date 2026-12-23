import {
  defineMfgProgram,
  MODULE_LIST,
} from "@handijitcom/engine-manufacturing-and-erp";
import { describe, expect, it } from "vitest";

import { minute, ONE, openShop, tableShop } from "../support/shop";

type Today = {
  readonly produced: readonly { name: string; quantity: number }[];
  readonly waiting: readonly {
    kind: string;
    channel: string;
    filters: object;
    total: number;
    rows: readonly object[];
  }[];
};

describe("Bugün", () => {
  it("names each thing that waits once, as its own list has it", () => {
    const { cut, detail, event, mount, order, reason, shop, table, top } =
      tableShop();
    const today = () => shop.call<Today>("dashboard.today");
    const kinds = () => today().waiting.map(({ kind }) => kind);
    expect(today()).toEqual({ produced: [], waiting: [] });

    const late = order(10, { due_on: "2026-12-20" });
    order(5, { due_on: "2026-12-24" });
    order(5, { due_on: "2027-02-01" });
    expect(kinds()).toEqual(["lateOrders", "dueOrders", "shortOrders"]);

    shop.stockIn(top, 100, { lot: "T-1", expiresOn: "2026-12-27" });
    shop.stockIn(top, 100, { lot: "T-2", expiresOn: "2026-12-01" });
    shop.call("workorders.release", { order: late.id, reason: "Yolda" });
    shop.save("quality.plan", {
      name: "Son",
      product: table.id,
      stage: "in_process",
      operation_name: "Kesim",
      points: [{ name: "Yüzey", kind: "attribute" }],
    });
    event(late.id, 1, "start", { at: minute(0) });
    event(late.id, 1, "good", { quantity: 9, at: minute(1) });
    const scratched = reason("scrap", "Çizik").id;
    event(late.id, 1, "scrap", {
      quantity: 1,
      reason: scratched,
      at: minute(1),
    });
    event(late.id, 2, "start", { at: minute(1) });
    event(late.id, 2, "good", { quantity: 4, at: minute(2) });
    const wrong = event(late.id, 2, "good", { quantity: 3, at: minute(3) });
    shop.call("shopfloor.event.reverse", { event: wrong, reason: "Yanlış" });
    expect(detail(late.id).operations).toHaveLength(2);
    // Only what the last operation made, without what was taken back.
    expect(today().produced).toMatchObject([
      { name: "Masa", quantity: 4 * ONE },
    ]);

    shop.save("quality.nonconformity", {
      origin: "customer",
      product: table.id,
      quantity: ONE,
      description: "Çizik",
    });
    const staff = shop.save("staff.employee", { name: "Ali Usta" });
    shop.save("quality.action", {
      subject: "Çizik",
      owner: staff.id,
      due_on: "2026-12-21",
    });
    shop.save("equipment.equipment", {
      name: "Testere",
      workcenter: cut.id,
      plans: [
        {
          name: "Aylık",
          interval: 1,
          interval_unit: "month",
          start_on: "2026-11-01",
        },
      ],
    });
    const drill = shop.save("equipment.equipment", {
      name: "Matkap",
      workcenter: mount.id,
    });
    shop.save("equipment.breakdown", {
      equipment: drill.id,
      description: "Durdu",
    });
    shop.call("stock.lot.setState", {
      lot: shop.stockIn(top, 1, { lot: "T-3" }),
      state: "quarantine",
      note: "Bakılacak",
    });
    const { waiting } = today();
    expect(new Set(waiting.map(({ kind }) => kind)).size).toBe(waiting.length);
    expect(waiting.map(({ kind, total }) => [kind, total])).toEqual([
      ["lateOrders", 1],
      ["dueOrders", 1],
      ["shortOrders", 3],
      ["inspections", 1],
      ["nonconformities", 1],
      ["lateActions", 1],
      ["dueMaintenance", 1],
      ["faulty", 1],
      ["quarantined", 1],
      ["expired", 1],
      ["expiring", 1],
    ]);
    for (const { channel, filters, rows, total } of waiting) {
      expect(shop.rows(channel, { filters })).toHaveLength(total);
      expect(rows.length).toBeGreaterThan(0);
    }
  });

  it("looks only where the program has a module", () => {
    const shop = openShop({
      program: defineMfgProgram({
        id: "small",
        name: "Küçük",
        glyph: "program-frame",
        modules: MODULE_LIST.filter(
          (module) => module !== "quality" && module !== "equipment"
        ),
      }),
    });
    expect(shop.call<Today>("dashboard.today").waiting).toEqual([]);
  });
});
