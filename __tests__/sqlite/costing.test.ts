import { describe, expect, it } from "vitest";

import { minute, ONE, openShop } from "../support/shop";
import type { OrderDetail } from "../support/shop";

const LIRA = ONE;

/** S07's product: two at 50 with 5 % scrap, one at 20, half an hour at 600 an hour, 15 %. */
const priced = () => {
  const shop = openShop();
  const panel = shop.product({ name: "Panel", purchase_price: 50 * LIRA });
  const foot = shop.product({ name: "Ayak", purchase_price: 20 * LIRA });
  const table = shop.product({ name: "Masa", type: "finished" });
  const cut = shop.station({ name: "Kesim", hourly_rate: 60_000 });
  shop.recipe({
    product: table.id,
    components: [
      { product: panel.id, quantity: 2 * ONE, scrap: 500 },
      { product: foot.id, quantity: ONE },
    ],
    operations: [{ name: "Kesim", workcenter: cut.id, unit_seconds: 1_800 }],
  });
  const standard = (product: string) =>
    shop.call<{ price: number; standard: Record<string, number> | null }>(
      "costing.product",
      { product }
    );
  return { shop, panel, foot, table, standard };
};

describe("a standard cost", () => {
  it("is the materials with their scrap, the time, and the overhead over both", () => {
    const { panel, shop, standard, table } = priced();
    expect(standard(table.id).standard).toMatchObject({
      material: 125 * LIRA,
      conversion: 300 * LIRA,
      overhead: 637_500,
      total: 4_887_500,
    });
    expect(standard(panel.id)).toMatchObject({
      price: 50 * LIRA,
      standard: null,
      lastOrder: null,
    });
    expect(shop.get("catalog.product", table.id)["standard_cost"]).toBeNull();
    expect(shop.call("costing.standard.recompute")).toEqual({ count: 1 });
    expect(shop.get("catalog.product", table.id)["standard_cost"]).toBe(
      4_887_500
    );
  });

  it("goes down through a part that is made here, by the price method the rules say", () => {
    const { shop, standard, table } = priced();
    const nail = shop.product({ name: "Çivi" });
    shop.stockIn(nail, 10, { price: 3 });
    const set = shop.product({ name: "Takım", type: "finished" });
    shop.recipe({
      product: set.id,
      output_quantity: 2 * ONE,
      components: [
        { product: table.id, quantity: 2 * ONE },
        { product: nail.id, quantity: 4 * ONE },
      ],
    });
    // Never bought: the stock's average stands in for its last price.
    expect(standard(set.id).standard).toMatchObject({
      material: 4_887_500 + 6 * LIRA,
      conversion: 0,
    });
    shop.call("core.settings.save", {
      key: "costing.costPrice",
      value: "average",
    });
    expect(standard(nail.id).price).toBe(3 * LIRA);
    // No recipe was ever put in force for it: it has no standard to keep.
    shop.save("bom.bom", {
      product: nail.id,
      valid_from: "2026-12-22",
      components: [{ product: table.id, quantity: ONE }],
    });
    expect(shop.call("costing.standard.recompute")).toEqual({ count: 2 });
  });
});

describe("an order's cost", () => {
  it("is what it took and ran, against the standard, and stays as it was closed", () => {
    const { foot, panel, shop, table } = priced();
    shop.stockIn(panel, 100, { price: 50 });
    shop.stockIn(foot, 100, { price: 20 });
    const { id } = shop.save("workorders.order", {
      product: table.id,
      planned_qty: 10 * ONE,
    });
    shop.call("workorders.release", { order: id });
    const detail = () =>
      shop.call<OrderDetail>("workorders.detail", { order: id });
    const [panels, feet] = detail().materials;
    expect(detail().cost?.unit).toBeNull();
    shop.call("workorders.issue", {
      order: id,
      lines: [
        { material: panels?.material, quantity: 226_800 },
        { material: feet?.material, quantity: 108_000 },
      ],
    });
    const event = (name: string, at: number, values: object = {}) =>
      shop.call("shopfloor.event", {
        operation: detail().operations[0]?.id,
        event: name,
        at: minute(at - 200),
        ...values,
      });
    event("start", 0);
    event("good", 330, { quantity: 10 * ONE });
    event("finish", 330);
    const cost = {
      good: 10 * ONE,
      unit: 534.75 * LIRA,
      actual: {
        material: 1_350 * LIRA,
        conversion: 3_300 * LIRA,
        overhead: 697.5 * LIRA,
        total: 5_347.5 * LIRA,
      },
      standard: { total: 4_887.5 * LIRA },
      difference: {
        material: 100 * LIRA,
        conversion: 300 * LIRA,
        overhead: 60 * LIRA,
        total: 460 * LIRA,
      },
    };
    expect(shop.call("costing.workOrder", { order: id })).toMatchObject(cost);
    expect(shop.call("costing.product", { product: table.id })).toMatchObject({
      lastOrder: { code: "UE-0001", ...cost },
    });
    shop.call("workorders.receiveOutput", { order: id, quantity: 10 * ONE });
    expect(shop.get("workorders.order", id)["status"]).toBe("closed");
    shop.save(
      "catalog.product",
      { purchase_price: 500 * LIRA },
      shop.get("catalog.product", panel.id)
    );
    expect(detail().cost).toMatchObject(cost);
  });
});
