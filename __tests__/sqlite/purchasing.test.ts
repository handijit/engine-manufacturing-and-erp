import { describe, expect, it } from "vitest";

import { ONE, tableShop } from "../support/shop";
import type { Row } from "../support/shop";

const ORDER = "purchasing.order";
const TODAY = "2026-12-22";

type NeedRow = Readonly<Record<string, unknown>> & {
  readonly product: string;
  readonly toOrder: number;
};

const buying = () => {
  const world = tableShop();
  const supplier = world.shop.firm("Orman A.Ş.", "supplier");
  const { shop } = world;
  const needs = () => shop.call<NeedRow[]>("purchasing.needs");
  const receive = (values: object) =>
    shop.call<Row>("stock.receipt.post", {
      contact: supplier.id,
      date: TODAY,
      ...values,
    });
  const buy = (values: object = {}) =>
    shop.save(ORDER, {
      contact: supplier.id,
      date: TODAY,
      lines: [{ product: world.screw.id, quantity: 100 * ONE }],
      ...values,
    });
  return { ...world, supplier, needs, receive, buy };
};

describe("a purchase order", () => {
  it("is waited for, comes in parts and ends when all of it is there", () => {
    const { buy, receive, screw, shop } = buying();
    const order = buy({ due_on: "2026-12-22" });
    expect(order).toMatchObject({ status: "draft", is_late: false });
    const get = () => shop.get(ORDER, order.id);
    shop.call(`${ORDER}.confirm`, { order: order.id });
    expect(get()).toMatchObject({
      number: "SAS2026000000001",
      status: "waiting",
      received_rate: 0,
    });
    const line = (quantity: number) => ({
      order: order.id,
      lines: [
        { product: screw.id, quantity: quantity * ONE, unitPrice: 3 * ONE },
      ],
    });
    const first = receive(line(40));
    expect(shop.get("stock.receipt", first.id)["order_number"]).toBe(
      "SAS2026000000001"
    );
    expect(get()).toMatchObject({ status: "partly", received_rate: 4_000 });
    expect(shop.call(`${ORDER}.detail`, { order: order.id })).toMatchObject([
      {
        name: "Vida",
        ordered: 100 * ONE,
        received: 40 * ONE,
        receivedRate: 4_000,
        left: 60 * ONE,
      },
    ]);
    expect(
      shop.refused(`${ORDER}.cancel`, { order: order.id, reason: "x" }).message
    ).toMatch(/mal gelmiş/u);
    receive(line(60));
    expect(get()["status"]).toBe("received");
    expect(shop.get("catalog.product", screw.id)["purchase_price"]).toBe(
      3 * ONE
    );
  });

  it("is late past its day, and closed when the rest will not come", () => {
    const { buy, shop } = buying();
    const late = buy({ date: "2026-12-01", due_on: "2026-12-10" });
    buy();
    const found = (filters: object) => shop.rows(ORDER, { filters }).length;
    expect(found({ late: true })).toBe(1);
    expect(found({ status: ["draft"] })).toBe(2);
    shop.call(`${ORDER}.confirm`, { order: late.id });
    shop.call(`${ORDER}.close`, { order: late.id, reason: "Gelmeyecek" });
    expect(shop.get(ORDER, late.id)).toMatchObject({
      status: "closed",
      is_late: false,
    });
  });
});

describe("what is short", () => {
  it("is the open orders' need and the critical level, less what is there or coming", () => {
    const { buy, needs, order, receive, screw, shop, supplier, table, top } =
      buying();
    expect(needs()).toEqual([]);
    order(10);
    // A made product is never bought, however low it is.
    const critical = (product: Row, level: number) =>
      shop.save(
        "catalog.product",
        { critical: level * ONE },
        shop.get("catalog.product", product.id)
      );
    critical(table, 5);
    critical(screw, 20);
    expect(needs()).toMatchObject([
      { name: "Tabla", forOrders: 10 * ONE, critical: 0, toOrder: 10 * ONE },
      {
        name: "Vida",
        forOrders: 40 * ONE,
        critical: 20 * ONE,
        toOrder: 60 * ONE,
        supplier: null,
      },
    ]);
    receive({
      lines: [
        { product: screw.id, quantity: 10 * ONE },
        { product: top.id, quantity: 4 * ONE, lotNo: "T-1" },
      ],
    });
    const [lot] = shop.rows("stock.lot");
    shop.call("stock.lot.setState", { lot: lot?.id, state: "quarantine" });
    const coming = buy({ lines: [{ product: screw.id, quantity: 15 * ONE }] });
    shop.call(`${ORDER}.confirm`, { order: coming.id });
    expect(needs()).toMatchObject([
      { name: "Tabla", inQuarantine: 4 * ONE, inStock: 0, toOrder: 6 * ONE },
      {
        name: "Vida",
        inStock: 10 * ONE,
        onTheWay: 15 * ONE,
        toOrder: 35 * ONE,
        supplier: supplier.id,
        supplierName: "Orman A.Ş.",
      },
    ]);
  });

  it("becomes a draft for each supplier, taken back together", () => {
    const { needs, order, screw, shop, supplier, top } = buying();
    const other = shop.firm("Vida Ltd.", "supplier");
    order(10);
    const create = (lines: object[]) => ({ lines, dueOn: "2026-12-30" });
    const made = shop.call<Row[]>(
      "purchasing.createOrders",
      create([
        { product: top.id, quantity: 10 * ONE, supplier: supplier.id },
        { product: screw.id, quantity: 40 * ONE, supplier: other.id },
      ])
    );
    expect(made).toMatchObject([
      { contact_name: "Orman A.Ş.", status: "draft", due_on: "2026-12-30" },
      { contact_name: "Vida Ltd.", line_count: 1 },
    ]);
    expect(needs()).toEqual([]);
    shop.engine.undo.undo();
    expect(shop.rows(ORDER)).toEqual([]);
    expect(needs()).toHaveLength(2);
    expect(
      shop.refused(
        "purchasing.createOrders",
        create([{ product: "yok", quantity: ONE, supplier: other.id }])
      ).code
    ).toBe("NOT_FOUND");
  });
});
