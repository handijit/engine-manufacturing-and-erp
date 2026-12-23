// What the pages ask beside the lists: where a code that was read leads, what an operation's page
// shows, and the records of one lot or of one order.
import { ATTACHMENT_RECORDS_CHANNEL } from "@handijitcom/engine-manufacturing-and-erp";
import { describe, expect, it } from "vitest";

import { minute, ONE, openShop, tableShop } from "../support/shop";
import type { Shop } from "../support/shop";

const TODAY = "2026-12-22";
const route = (shop: Shop, code: string) =>
  shop.call<{ kind: string; id: string; inspection: string | null } | null>(
    "shell.scan.route",
    { code }
  );
const codes = (shop: Shop, channel: string, filters: object) =>
  shop
    .rows(channel, { filters })
    .map((row) => row["code"] ?? row["number"] ?? row["lot_no"]);

describe("a code that was read", () => {
  it("leads to the lot, the order, the box or the product it is of", () => {
    const { order, shop, top } = tableShop();
    const lot = shop.stockIn(top, 10, { lot: "TB-1" });
    const made = order(2);
    const box = shop.save("trace.package", { kind: "box" });
    shop.save("catalog.product", { barcode: "8690000000012" }, top);
    expect(route(shop, " tb-1 ")).toEqual({
      kind: "lot",
      id: lot,
      inspection: null,
    });
    expect(route(shop, made["code"] as string)).toMatchObject({
      kind: "work_order",
      id: made.id,
    });
    expect(route(shop, box["code"] as string)).toMatchObject({
      kind: "package",
      id: box.id,
    });
    expect(route(shop, "8690000000012")).toMatchObject({
      kind: "product",
      id: top.id,
    });
    expect(route(shop, "yok")).toBeNull();
  });

  it("names the control a lot waits for, and is refused when two records carry it", () => {
    const { shop, table, top } = tableShop();
    shop.save("quality.plan", {
      name: "Giriş",
      product: top.id,
      stage: "incoming",
      sample_count: 1,
      points: [{ name: "Yüzey", kind: "attribute" }],
    });
    const { lots } = shop.call<{ lots: { lot: string; inspection: string }[] }>(
      "stock.receipt.post",
      {
        contact: shop.firm("Levha", "supplier").id,
        order: null,
        date: TODAY,
        dispatchNo: "",
        lines: [
          { product: top.id, quantity: ONE, unitPrice: ONE, lotNo: "TB-9" },
        ],
      }
    );
    expect(route(shop, "TB-9")).toEqual({
      kind: "lot",
      id: lots[0]?.lot,
      inspection: lots[0]?.inspection,
    });
    shop.stockIn(table, 1, { lot: "TB-9" });
    expect(shop.refused("shell.scan.route", { code: "TB-9" }).message).toMatch(
      /birden çok kayıtta var/u
    );
  });
});

describe("a work order's page", () => {
  it("tells what was written at the stations and which of them stands still", () => {
    const { cut, detail, event, order, reason, shop } = tableShop();
    const { id } = order(5);
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    const jam = reason("downtime", "Ayar");
    event(id, 1, "start", { at: minute(0) });
    const wrong = event(id, 1, "good", { quantity: 1, at: minute(5) });
    event(id, 1, "down_start", { reason: jam.id, at: minute(10) });
    shop.call("shopfloor.event.reverse", {
      event: wrong,
      reason: "Yanlış",
    });
    const { log, operations } = detail(id) as unknown as {
      log: Record<string, unknown>[];
      operations: { isDown: boolean }[];
    };
    expect(operations.map(({ isDown }) => isDown)).toEqual([true, false]);
    expect(log).toMatchObject([
      { event: "down_start", reason: "Ayar", isReversed: false },
      { event: "good", isReversed: true, reverseReason: "Yanlış" },
      { event: "start", operation: "Kesim", isReversed: false },
    ]);
    const queue =
      shop.call<{ isDown: number; workcenter: string }[]>("workorders.queue");
    expect(queue.find(({ workcenter }) => workcenter === cut.id)?.isDown).toBe(
      1
    );
    event(id, 1, "down_end", { at: minute(12) });
    expect(
      (detail(id).operations as unknown as { isDown: boolean }[])[0]?.isDown
    ).toBe(false);
  });
});

describe("the lists of one lot and of one order", () => {
  it("say who brought a lot, which order made it, and find it in the top bar", () => {
    const { order, shop, top } = tableShop();
    const supplier = shop.firm("Levha", "supplier");
    const { lots } = shop.call<{ lots: { lot: string }[] }>(
      "stock.receipt.post",
      {
        contact: supplier.id,
        order: null,
        date: TODAY,
        dispatchNo: "",
        lines: [
          { product: top.id, quantity: ONE, unitPrice: ONE, lotNo: "TB-1" },
        ],
      }
    );
    expect(shop.get("stock.lot", lots[0]?.lot as string)).toMatchObject({
      supplier: supplier.id,
      supplier_name: "Levha",
      order: null,
    });
    const { id } = order(1);
    expect(id).toBeTruthy();
    expect(shop.call("shell.search", { text: "TB-1" })).toMatchObject([
      { kind: "lot", title: "TB-1", subtitle: "Tabla · Serbest" },
    ]);
  });

  it("are asked by the lot and by the order", () => {
    const { shop, table } = tableShop();
    const customer = shop.firm("Kafe");
    const lot = shop.stockIn(table, 5, { lot: "MS-1" }) as string;
    const paper = shop.save("orders.order", {
      contact: customer.id,
      date: TODAY,
      due_on: TODAY,
      lines: [{ product: table.id, quantity: 2 * ONE, unit_price: ONE }],
    });
    shop.call("orders.shipment.post", {
      contact: customer.id,
      date: TODAY,
      order: paper.id,
      lines: [{ product: table.id, lot, quantity: ONE }],
    });
    expect(codes(shop, "orders.shipment", { order: [paper.id] })).toHaveLength(
      1
    );
    expect(
      codes(shop, "orders.shipment", {
        order: ["0199b7c0-0000-7000-8000-000000000000"],
      })
    ).toEqual([]);
    const fault = shop.save("quality.nonconformity", {
      origin: "customer",
      product: table.id,
      lot,
      quantity: ONE,
      description: "Çizik",
    });
    expect(codes(shop, "quality.nonconformity", { lot: [lot] })).toEqual([
      fault["code"],
    ]);
    expect(
      codes(shop, "quality.nonconformity", {
        order: ["0199b7c0-0000-7000-8000-000000000000"],
      })
    ).toEqual([]);
    const action = shop.save("quality.action", {
      subject: "Neden",
      nonconformity: fault.id,
      owner: shop.save("staff.employee", { name: "Elif Su" }).id,
      due_on: TODAY,
    });
    expect(action["nonconformity_code"]).toBe(fault["code"]);
  });
});

it("keeps the records of the files for main alone", () => {
  const shop = openShop();
  expect(shop.engine.ops[ATTACHMENT_RECORDS_CHANNEL]).toBeDefined();
});
