// A workshop without operations writes what was spoilt where the goods come in.
import { expect, it } from "vitest";

import { PRODUCTION_REPORTS } from "../../lib/sqlite/reports/production";
import { ONE, openShop } from "../support/shop";

const ORDER = "workorders.order";

/** Tables of 4 m of timber each, made without an operation. */
const plainShop = (now?: () => number) => {
  const shop = openShop(now === undefined ? {} : { now });
  const timber = shop.product({ name: "Tahta" });
  const table = shop.product({ name: "Masa", type: "finished" });
  shop.recipe({
    product: table.id,
    components: [{ product: timber.id, quantity: 4 * ONE }],
    operations: [],
  });
  shop.stockIn(timber, 100);
  const start = (quantity: number): string => {
    const { id } = shop.save(ORDER, {
      product: table.id,
      planned_qty: quantity * ONE,
    });
    shop.call("workorders.release", { order: id });
    return id;
  };
  const receive = (order: string, good: number | null, more: object = {}) =>
    shop.call<{ isClosed: boolean; posting: string }>(
      "workorders.receiveOutput",
      { order, quantity: good === null ? null : good * ONE, ...more }
    );
  const scrapOf = (from: string, to = from) =>
    shop
      .call<{ rows: { values: Record<string, unknown> }[] }>(
        "dashboard.report.page",
        {
          id: "shopfloor.scrap",
          request: { filters: { period: { from, to } } },
        }
      )
      .rows.map(({ values }) => values);
  return { shop, timber, table, start, receive, scrapOf };
};

it("nine sound and one broken close an order of ten, and the broken one's timber is gone", () => {
  const { receive, scrapOf, shop, start, table, timber } = plainShop();
  const id = start(10);
  expect(receive(id, 9, { scrap: ONE })).toMatchObject({ isClosed: true });
  expect(shop.get(ORDER, id)).toMatchObject({
    status: "closed",
    good_qty: 9 * ONE,
    scrap_qty: ONE,
  });
  expect(shop.onHand(table)).toBe(9);
  expect(shop.onHand(timber)).toBe(60);
  expect(scrapOf("2026-12-22")).toMatchObject([
    {
      operation: "Mamul girişi",
      reason: "Nedeni yazılmadı",
      scrap: ONE,
      rate: 1_000,
    },
  ]);
});

it("an entry of scrap alone, with its reason, and all of an order spoilt", () => {
  const { receive, scrapOf, shop, start, table, timber } = plainShop();
  const id = start(2);
  const reason = shop.save("shopfloor.reason", {
    kind: "scrap",
    name: "Kırıldı",
  });
  expect(
    receive(id, null, { scrap: ONE, scrapReason: reason.id })
  ).toMatchObject({ isClosed: false, inspection: null });
  expect(shop.get(ORDER, id)["status"]).toBe("in_progress");
  expect(receive(id, null, { scrap: ONE })).toMatchObject({ isClosed: true });
  expect(shop.onHand(table)).toBe(0);
  expect(shop.onHand(timber)).toBe(92);
  expect(
    scrapOf("2026-12-22")
      .map((row) => [row["reason"], row["rate"]])
      .toSorted()
  ).toEqual([
    ["Kırıldı", 5_000],
    ["Nedeni yazılmadı", 5_000],
  ]);
  // The reason is on a record: it stays.
  expect(
    shop.refused("shopfloor.reason:remove", { id: reason.id, version: 1 }).code
  ).toBe("WRONG_STATUS");
});

it("taken back on a later day it comes off that day, and the order is open again", () => {
  let day = "2026-12-22";
  const { receive, scrapOf, shop, start, table, timber } = plainShop(() =>
    Date.parse(`${day}T09:00:00.000Z`)
  );
  const id = start(10);
  const { posting } = receive(id, 9, { scrap: ONE });
  const before = scrapOf("2026-12-22");
  day = "2026-12-29";
  shop.call("workorders.posting.reverse", { posting, reason: "Yanlış" });
  expect(shop.get(ORDER, id)).toMatchObject({ scrap_qty: 0, good_qty: 0 });
  expect(shop.get(ORDER, id)["status"]).not.toBe("closed");
  expect(shop.onHand(table)).toBe(0);
  expect(shop.onHand(timber)).toBe(100);
  expect(scrapOf("2026-12-22")).toEqual(before);
  expect(scrapOf("2026-12-29")).toMatchObject([{ scrap: -ONE, rate: null }]);
  // An entry of scrap alone has no goods to give back.
  const alone = receive(id, null, { scrap: ONE });
  shop.call("workorders.posting.reverse", {
    posting: alone.posting,
    reason: "Yanlış",
  });
  expect(shop.onHand(timber)).toBe(100);
});

it("nothing at all, another list's reason and an order with operations are refused", () => {
  const { shop, start, table, timber } = plainShop();
  const id = start(2);
  const field = (input: object) =>
    shop.refused("workorders.receiveOutput", { order: id, ...input }).fields[0]
      ?.field;
  expect(field({})).toBe("quantity");
  const stop = shop.save("shopfloor.reason", {
    kind: "downtime",
    name: "Elektrik",
  });
  expect(field({ quantity: ONE, scrap: ONE, scrapReason: stop.id })).toBe(
    "scrapReason"
  );
  const saw = shop.station({ name: "Testere" });
  const chair = shop.product({ name: "Sandalye", type: "finished" });
  shop.recipe({
    product: chair.id,
    components: [{ product: timber.id, quantity: ONE }],
    operations: [{ name: "Kesim", workcenter: saw.id, unit_seconds: 60 }],
  });
  const made = shop.save(ORDER, { product: chair.id, planned_qty: ONE });
  shop.call("workorders.release", { order: made.id });
  expect(
    shop.refused("workorders.receiveOutput", { order: made.id, scrap: ONE })
      .fields[0]?.field
  ).toBe("scrap");
  expect(shop.onHand(table)).toBe(0);
});

it("the scrap report reads the movements of its period's entries, not of all there are", () => {
  const { shop } = plainShop();
  const source = PRODUCTION_REPORTS.find(({ id }) => id === "shopfloor.scrap")
    ?.source as (values: object) => { params: string[]; sql: string };
  const { params, sql } = source({
    period: { from: "2026-12-01", to: "2026-12-31" },
  });
  const read = shop.engine.read
    .all<{ detail: string }>(`EXPLAIN QUERY PLAN ${sql}`, ...params)
    .map(({ detail }) => detail)
    .filter((detail) => /^(SCAN|SEARCH) m USING/.test(detail));
  expect(read).toHaveLength(2);
  for (const detail of read)
    expect(detail).toContain("source_type=? AND source_id=?");
});
