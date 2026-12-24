import { describe, expect, it } from "vitest";

import { minute, ONE, tableShop } from "../support/shop";
import type { Row } from "../support/shop";

const TODAY = "2026-12-22";

describe("a hundred tables from their order to their shipment (S01, S12)", () => {
  it("are bought for, made, packed and sent, and every step says how far it is", () => {
    const { detail, event, reason, screw, shop, table, top } = tableShop();
    const customer = shop.firm("Yıldız Mobilya");
    const supplier = shop.firm("Orman A.Ş.", "supplier");
    const order = shop.save("orders.order", {
      contact: customer.id,
      date: TODAY,
      due_on: "2027-01-15",
      lines: [{ product: table.id, quantity: 100 * ONE }],
    });
    const now = () => shop.get("orders.order", order.id);
    const { orders } = shop.call<{ orders: { id: string }[] }>(
      "orders.order.createWorkOrders",
      { order: order.id }
    );
    const id = orders[0]?.id as string;
    expect(now()["status"]).toBe("open");

    // Both materials are short: they are ordered, come in as lots and are freed.
    const free = () =>
      shop
        .call<{ missing: number }[]>("workorders.availability", { order: id })
        .map(({ missing }) => missing / ONE);
    expect(free()).toEqual([100, 400]);
    const needs =
      shop.call<{ product: string; toOrder: number }[]>("purchasing.needs");
    const [bought] = shop.call<Row[]>("purchasing.createOrders", {
      lines: needs.map(({ product, toOrder }) => ({
        product,
        quantity: toOrder,
        supplier: supplier.id,
      })),
    }) as [Row];
    shop.call("core.settings.save", {
      key: "stock.quarantineReceipts",
      value: true,
    });
    const { lots } = shop.call<{ lots: { lot: string }[] }>(
      "stock.receipt.post",
      {
        contact: supplier.id,
        order: bought.id,
        date: TODAY,
        lines: [
          { product: top.id, quantity: 100 * ONE, lotNo: "T-1" },
          { product: screw.id, quantity: 400 * ONE },
        ],
      }
    );
    const lot = lots[0]?.lot as string;
    expect(shop.get("purchasing.order", bought.id)["status"]).toBe("received");
    expect(free()).toEqual([100, 0]);
    shop.call("stock.lot.setState", { lot, state: "released" });
    expect(
      shop.call<{ warnings: string[] }>("workorders.release", { order: id })
        .warnings
    ).toEqual([]);
    expect(now()["status"]).toBe("in_production");

    // Only the boards' lot is read; the screws go by the recipe.
    shop.call("workorders.issue", {
      order: id,
      lines: [
        {
          material: detail(id).materials[0]?.material,
          lot,
          quantity: 100 * ONE,
        },
      ],
    });
    const scratched = reason("scrap", "Çizik").id;
    event(id, 1, "start", { at: minute(0) });
    event(id, 1, "good", { quantity: 100, at: minute(60) });
    event(id, 1, "finish", { at: minute(60) });
    event(id, 2, "start", { at: minute(60) });
    event(id, 2, "good", { quantity: 98, at: minute(200) });
    event(id, 2, "scrap", { quantity: 2, reason: scratched, at: minute(200) });
    event(id, 2, "finish", { at: minute(200) });
    const output = shop.call<{ lot: string; lotNo: string }>(
      "workorders.receiveOutput",
      { order: id, quantity: 98 * ONE }
    );
    expect(now()).toMatchObject({ made_rate: 9_800, shipped_rate: 0 });
    expect(shop.get("workorders.order", id)["status"]).toBe("closed");

    const box = shop.save("trace.package", {});
    shop.call("trace.package.scanIn", {
      package: box.id,
      code: output.lotNo,
      quantity: 98 * ONE,
    });
    shop.call("trace.package.close", { package: box.id });
    const sent = shop.call<Row>("orders.shipment.post", {
      contact: customer.id,
      order: order.id,
      date: TODAY,
      packages: [box.id],
    });
    expect(
      shop.call("orders.shipment.detail", { shipment: sent.id })
    ).toMatchObject({
      lines: [{ name: "Masa", quantity: 98 * ONE, lotNo: output.lotNo }],
      packages: [{ code: "KL-0001" }],
    });
    // Two are still owed: they are made anew, or the order is closed without them.
    expect(now()).toMatchObject({ shipped_rate: 9_800, status: "open" });
    shop.call("orders.order.close", { order: order.id, reason: "Razı oldu" });
    expect(now()["status"]).toBe("closed");

    const { nodes, shipments } = shop.call<{
      nodes: { name: string; lotNo: string | null }[];
      shipments: object[];
    }>("trace.genealogy", { lot, direction: "forward" });
    expect(nodes.at(-1)).toMatchObject({ name: "Masa", lotNo: output.lotNo });
    expect(shipments).toMatchObject([
      { contactName: "Yıldız Mobilya", quantity: 98 * ONE },
    ]);
    expect([top, screw, table].map(shop.onHand)).toEqual([0, 0, 0]);
  });
});
