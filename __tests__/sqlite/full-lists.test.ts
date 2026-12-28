import { describe, expect, it } from "vitest";

import { ONE, tableShop } from "../support/shop";
import type { Row } from "../support/shop";

const ORDER = "orders.order";
const BUY = "purchasing.order";
const TODAY = "2026-12-22";

const ordered = (values: object = {}) => {
  const world = tableShop();
  const { shop, table } = world;
  const firm = shop.save("party.contact", {
    name: "Defne Mobilya",
    kind: "customer",
    phone: "0532 111 22 33",
  });
  const order = shop.save(ORDER, {
    contact: firm.id,
    date: TODAY,
    due_on: TODAY,
    lines: [{ product: table.id, quantity: 4 * ONE, unit_price: 250 * ONE }],
    ...values,
  });
  const now = () => shop.get(ORDER, order.id);
  const discount = (value: object | null) =>
    shop.call<Row>(`${ORDER}.discount`, { order: order.id, discount: value });
  return { ...world, firm, order, now, discount };
};

describe("a list tells the work without the record being opened", () => {
  it("names an order's goods, its firm's telephone and its amount", () => {
    const { firm, shop, table } = ordered();
    const [row] = shop.rows(ORDER);
    expect(row).toMatchObject({
      contact_name: "Defne Mobilya",
      contact_phone: "+905321112233",
      work: `${table["name"] as string} 4 adet`,
      total: 100_000,
      discount: null,
      discount_rate: null,
    });
    expect(shop.rows("party.contact").find(({ id }) => id === firm.id)).toEqual(
      expect.objectContaining({
        last_work: `${table["name"] as string} 4 adet`,
        last_on: TODAY,
        open_orders: 1,
      })
    );
  });

  it("says nothing of a firm without orders and counts no order that ended", () => {
    const { firm, order, shop } = ordered();
    const other = shop.firm("Orman A.Ş.", "supplier");
    expect(shop.get("party.contact", other.id)).toMatchObject({
      last_work: null,
      last_on: null,
      open_orders: null,
    });
    shop.call(`${ORDER}.confirm`, { order: order.id });
    shop.call(`${ORDER}.cancel`, { order: order.id, reason: "Vazgeçti" });
    expect(shop.get("party.contact", firm.id)["open_orders"]).toBe(0);
  });

  it("says who a work order is made for and what is left of it", () => {
    const { order, shop } = ordered();
    const { orders } = shop.call<{ orders: readonly { id: string }[] }>(
      `${ORDER}.createWorkOrders`,
      { order: order.id, isToStart: true }
    );
    const id = (orders[0] as { id: string }).id;
    expect(shop.get("workorders.order", id)).toMatchObject({
      contact_name: "Defne Mobilya",
      left_qty: 4 * ONE,
    });
    shop.call("workorders.cancel", { order: id, reason: "Vazgeçildi" });
    expect(shop.get("workorders.order", id)["left_qty"]).toBeNull();
  });

  it("opens the orders given years ago with the others", () => {
    const { screw, shop } = tableShop();
    const supplier = shop.firm("Orman A.Ş.", "supplier");
    shop.save(BUY, {
      contact: supplier.id,
      date: "2023-12-22",
      lines: [{ product: screw.id, quantity: ONE }],
    });
    expect(shop.rows(BUY)).toHaveLength(1);
  });
});

describe("the discount of a whole order", () => {
  it("is an amount that stays as it is while the lines change", () => {
    const { discount, now, shop, table } = ordered();
    expect(discount({ amount: 25_000 })).toMatchObject({
      discount: 25_000,
      discount_rate: null,
      total: 75_000,
    });
    shop.save(
      ORDER,
      {
        lines: [
          { product: table.id, quantity: 8 * ONE, unit_price: 250 * ONE },
        ],
      },
      now()
    );
    expect(now()).toMatchObject({ discount: 25_000, total: 175_000 });
  });

  it("is counted anew when it is a rate, and VAT is on what is left", () => {
    const { discount, now, order, shop, table } = ordered();
    discount({ rate: 1_000 });
    expect(now()).toMatchObject({ discount: 10_000, discount_rate: 1_000 });
    shop.save(
      ORDER,
      {
        lines: [
          { product: table.id, quantity: 8 * ONE, unit_price: 250 * ONE },
        ],
      },
      now()
    );
    expect(now()).toMatchObject({ discount: 20_000, total: 180_000 });
    expect(shop.call(`${ORDER}.totals`, { order: order.id })).toMatchObject({
      subtotal: 180_000,
      discount: 20_000,
      discountRate: 1_000,
      vat: 36_000,
      payable: 216_000,
    });
    shop.engine.undo.undo();
    shop.engine.undo.undo();
    expect(now()).toMatchObject({ discount: null, total: 100_000 });
  });

  it("is taken off again, and never more than the order comes to", () => {
    const { discount, now, order, shop } = ordered();
    discount({ amount: 100_000 });
    expect(now()["total"]).toBeNull();
    expect(discount(null)).toMatchObject({ discount: null, total: 100_000 });
    expect(
      shop.refused(`${ORDER}.discount`, {
        order: order.id,
        discount: { amount: 100_001 },
      }).message
    ).toBe("İskonto siparişin tutarını (1.000,00 TL) aşamaz.");
    for (const bad of [{ amount: -1 }, { rate: 10_001 }, { rate: 0 }])
      expect(
        shop.refusal(`${ORDER}.discount`, { order: order.id, discount: bad })
      ).toBeTruthy();
  });

  it("says why it does not change once the order is approved", () => {
    const { order, shop } = ordered();
    shop.call(`${ORDER}.confirm`, { order: order.id });
    expect(
      shop.refused(`${ORDER}.discount`, {
        order: order.id,
        discount: { rate: 1_000 },
      }).message
    ).toBe(
      "Onaylanan siparişin iskontosu değişmez. Siparişi iptal edip yenisini açın."
    );
  });

  it("stands on the paper of an order to a supplier", () => {
    const { screw, shop } = tableShop();
    const supplier = shop.firm("Orman A.Ş.", "supplier");
    const { id } = shop.save(BUY, {
      contact: supplier.id,
      date: TODAY,
      lines: [{ product: screw.id, quantity: 100 * ONE, unit_price: 2 * ONE }],
    });
    shop.call(`${BUY}.discount`, { order: id, discount: { rate: 1_000 } });
    expect(shop.call(`${BUY}.totals`, { order: id })).toMatchObject({
      subtotal: 18_000,
      discount: 2_000,
    });
  });
});
