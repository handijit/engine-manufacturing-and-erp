// A report opened on a past day says what was so that day, whatever was written since.
import type { ReportDefinition } from "@handijitcom/report";
import { expect, it } from "vitest";

import { datedReports, reportsOn, SHOWS_NOW, SINCE } from "../support/past";
import { ONE, tableShop } from "../support/shop";

const FIRST = "2026-12-22";
const LATER = "2026-12-29";

it("a past day keeps what an order cost, what was made and by whom, and what was thrown away", () => {
  let day = FIRST;
  const { cut, detail, event, order, reason, screw, shop, top } = tableShop({
    now: () => Date.parse(`${day}T09:00:00.000Z`),
  });
  const by = { employee: shop.save("staff.employee", { name: "Ali" }).id };
  const scrap = reason("scrap", "Çizik").id;
  /** Three tables from start to end, one more spoilt. */
  const make = (lot: string, price: number): string => {
    shop.stockIn(screw, 100, { price });
    const wood = shop.stockIn(top, 10, { lot, price: 50 * price });
    const { id } = order(4);
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    const line = detail(id).materials.find(({ name }) => name === "Tabla");
    shop.call("workorders.issue", {
      order: id,
      lines: [{ material: line?.material, lot: wood, quantity: 4 * ONE }],
    });
    for (const seq of [1, 2]) {
      event(id, seq, "start", by);
      event(id, seq, "good", { ...by, quantity: seq === 1 ? 4 : 3 });
      if (seq === 2)
        event(id, seq, "scrap", { ...by, quantity: 1, reason: scrap });
      event(id, seq, "finish", by);
    }
    shop.call("workorders.receiveOutput", { order: id, quantity: 3 * ONE });
    if (shop.get("workorders.order", id)["status"] !== "closed")
      shop.call("workorders.close", { order: id });
    return id;
  };
  make("T-1", 1);
  const reports = datedReports(shop);
  const before = reportsOn(shop, reports, FIRST);
  for (const id of ["costing.orders", "shopfloor.staff", "shopfloor.scrap"])
    expect(before[id], id).not.toBe("");

  day = LATER;
  shop.save(
    "bom.workcenter",
    { hourly_rate: 900_000 },
    shop.get("bom.workcenter", cut.id)
  );
  make("T-2", 7);
  expect(reportsOn(shop, reports, FIRST)).toEqual(before);
  expect(reportsOn(shop, reports, LATER)).not.toEqual(before);
});

it("the reports of what is there now ask for no day", () => {
  const { shop } = tableShop();
  for (const id of ["orders.progress", "quality.actions", "outsourcing.jobs"]) {
    const { filters = [] } = shop.call<{ definition: ReportDefinition }>(
      "dashboard.report.get",
      { id }
    ).definition;
    expect(filters.map(({ type }) => type)).not.toContain("date");
  }
});

it("names only reports there are among those that show today", () => {
  const { shop } = tableShop();
  const ids = new Set(
    shop
      .call<{ reports: { id: string }[] }[]>("dashboard.report.list")
      .flatMap(({ reports }) => reports.map(({ id }) => id))
  );
  expect(
    [...Object.keys(SHOWS_NOW), ...Object.keys(SINCE)].filter(
      (id) => !ids.has(id)
    )
  ).toEqual([]);
});
