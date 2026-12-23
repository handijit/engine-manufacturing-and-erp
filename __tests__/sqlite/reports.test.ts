import { MODULE_LIST } from "@handijitcom/engine-manufacturing-and-erp";
import { initialValues } from "@handijitcom/report";
import type { ReportDefinition } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { minute, ONE } from "../support/shop";
import type { Row } from "../support/shop";
import { TODAY, workshop } from "../support/workshop";
import type { Workshop } from "../support/workshop";

type Page = {
  readonly rows: readonly {
    readonly values: Readonly<Record<string, unknown>>;
  }[];
};

const definitionOf = ({ shop }: Workshop, id: string): ReportDefinition =>
  shop.call<{ definition: ReportDefinition }>("dashboard.report.get", { id })
    .definition;
/** A report's rows as it opens, with the filters a test adds. */
const report = (
  world: Workshop,
  id: string,
  filters: object = {},
  grouping: string | null = null
) =>
  world.shop
    .call<Page>("dashboard.report.page", {
      id,
      request: {
        filters: {
          ...initialValues(definitionOf(world, id), TODAY),
          ...filters,
        },
        limit: 50,
        grouping,
      },
    })
    .rows.map(({ values }) => values);

describe("the reports", () => {
  it("say what the stations made, lost and waited for", () => {
    const world = workshop();
    expect(report(world, "shopfloor.daily")).toEqual([
      expect.objectContaining({
        day: TODAY,
        product: "Masa",
        station: "Kesim",
        good: 8 * ONE,
        scrap: 2 * ONE,
      }),
    ]);
    expect(report(world, "shopfloor.downtime")).toEqual([
      expect.objectContaining({
        reason: "Ayar",
        person: "Ali Usta",
        minutes: 15,
      }),
    ]);
    expect(report(world, "shopfloor.scrap")).toEqual([
      expect.objectContaining({
        operation: "Kesim",
        reason: "Çizik",
        scrap: 2 * ONE,
        rate: 2_000,
      }),
    ]);
    // Ten minutes before the stop and fifteen after it.
    expect(report(world, "shopfloor.staff")).toEqual([
      expect.objectContaining({
        person: "Ali Usta",
        good: 8 * ONE,
        scrap: 2 * ONE,
        minutes: 25,
      }),
    ]);
  });

  it("follow a customer's order and what its work costs", () => {
    const world = workshop();
    const { event, made, shop } = world;
    expect(report(world, "orders.progress")).toEqual([
      expect.objectContaining({
        customer: "Yıldız Mobilya",
        quantity: 10 * ONE,
        made: 0,
        open_qty: 10 * ONE,
        operation: "Montaj",
        late_days: 0,
      }),
    ]);
    const costs = () => report(world, "costing.orders")[0];
    const answered = shop.call<{ actual: { total: number } }>(
      "costing.workOrder",
      { order: made.id }
    );
    expect(costs()).toMatchObject({
      code: made["code"],
      status_name: "Üretimde",
      day: null,
      total: Math.round(answered.actual.total / 100),
    });
    event(made.id, 2, "start", { at: minute(40) });
    event(made.id, 2, "good", { quantity: 8, at: minute(50) });
    event(made.id, 2, "finish", { at: minute(50) });
    shop.call("workorders.receiveOutput", {
      order: made.id,
      quantity: 8 * ONE,
    });
    shop.call("workorders.close", { order: made.id, reason: "Fire" });
    // Closed: the cost it was closed with.
    expect(costs()).toMatchObject({ day: TODAY, good: 8 * ONE });
    expect(report(world, "orders.progress")).toEqual([
      expect.objectContaining({ made: 8 * ONE, operation: "" }),
    ]);
    shop.call("costing.standard.recompute", {});
    expect(report(world, "costing.standard")).toEqual([
      expect.objectContaining({ product: "Masa", revision: 1 }),
    ]);
  });

  it("know the stock, what is short and where each lot went", () => {
    const world = workshop();
    const { customer, good, made, screw, shop } = world;
    shop.call("stock.dispose", {
      product: screw.id,
      quantity: 3 * ONE,
      reason: "damaged",
    });
    expect(report(world, "stock.state")).toEqual([
      expect.objectContaining({
        product: "Tabla",
        type_name: "Hammadde",
        quantity: 30 * ONE,
        held: 20 * ONE,
        value: 150_000,
        level_name: "Yeterli",
      }),
      expect.objectContaining({
        product: "Vida",
        critical: 900 * ONE,
        level_name: "Kritik altında",
      }),
    ]);
    expect(report(world, "stock.differences")).toEqual([
      expect.objectContaining({
        product: "Vida",
        kind_name: "İmha ve hurda",
        quantity: -3 * ONE,
        value: -300,
      }),
    ]);
    const needs =
      shop.call<{ product: string; toOrder: number }[]>("purchasing.needs");
    expect(
      report(world, "purchasing.needs").map(({ missing }) => missing)
    ).toEqual(needs.map(({ toOrder }) => toOrder));
    expect(needs).not.toEqual([]);

    const { event } = world;
    event(made.id, 2, "start", { at: minute(40) });
    event(made.id, 2, "good", { quantity: 8, at: minute(50) });
    const { lot } = shop.call<{ lot: string }>("workorders.receiveOutput", {
      order: made.id,
      quantity: 8 * ONE,
    });
    shop.call("orders.shipment.post", {
      contact: customer.id,
      date: TODAY,
      lines: [{ product: world.table.id, lot, quantity: 5 * ONE }],
    });
    expect(report(world, "trace.lots", { lot: "T-1" })).toEqual([
      expect.objectContaining({
        product: "Tabla",
        lot: "T-1",
        quantity: 10 * ONE,
        order_code: made["code"],
        made: "Masa",
        customers: "Yıldız Mobilya",
      }),
    ]);
    shop.call("trace.recall.open", { lot: good.lot, reason: "Çatlak" });
    expect(
      report(world, "trace.recalls").map(({ product, quantity }) => [
        product,
        quantity,
      ])
    ).toEqual(
      expect.arrayContaining([
        ["Tabla", 10 * ONE],
        ["Masa", 3 * ONE],
      ])
    );
  });

  it("list what firms hold, late by the day asked", () => {
    const world = workshop();
    const { detail, made, shop } = world;
    const vendor = shop.firm("Montaj Ltd.", "subcontractor");
    const job = shop.call<Row>("outsourcing.send", {
      operation: detail(made.id).operations[1]?.id,
      contact: vendor.id,
      quantity: 8 * ONE,
      sentOn: "2026-12-20",
      expectedOn: "2026-12-21",
    });
    shop.call("outsourcing.return", {
      job: job.id,
      good: 5 * ONE,
      scrap: 0,
      on: TODAY,
    });
    expect(report(world, "outsourcing.jobs")).toEqual([
      expect.objectContaining({
        vendor: "Montaj Ltd.",
        good: 5 * ONE,
        remaining: 3 * ONE,
        late_days: 1,
      }),
    ]);
  });

  it("name what was looked at, what was wrong and what was served", () => {
    const world = workshop();
    const { plan, shop } = world;
    expect(report(world, "quality.controls", {}, "supplier")).toMatchObject([
      { supplier: "Orman A.Ş.", passed: 1, failed: 1 },
    ]);
    expect(report(world, "quality.nonconformities")).toEqual([
      expect.objectContaining({
        origin_name: "Tedarikçi",
        lot: "T-2",
        quantity: 20 * ONE,
        decision_name: "Karar bekliyor",
        actions: 1,
      }),
    ]);
    expect(report(world, "quality.actions")).toEqual([
      expect.objectContaining({ owner: "Ali Usta", late_days: 2 }),
    ]);
    expect(report(world, "equipment.plans")).toEqual([
      expect.objectContaining({
        equipment: "Testere",
        station: "Kesim",
        plan: "Yağlama",
        last_on: null,
        next_on: "2026-12-01",
        status_name: "Gecikti",
      }),
    ]);
    shop.call("equipment.maintenance.complete", {
      plan: plan?.id,
      doneOn: TODAY,
      work: "Yağlandı",
    });
    expect(report(world, "equipment.plans")).toEqual([
      expect.objectContaining({ last_on: TODAY, status_name: "Zamanı var" }),
    ]);
    expect(report(world, "equipment.services")).toEqual([
      expect.objectContaining({ day: TODAY, work: "Yağlandı" }),
    ]);
    expect(report(world, "equipment.breakdowns")).toEqual([
      expect.objectContaining({
        equipment: "Matkap",
        work: "Kömür değişti",
        minutes: 90,
      }),
    ]);
  });

  it("open in every grouping", () => {
    const world = workshop();
    const { shop } = world;
    const groups = shop.call<{ module: string; reports: { id: string }[] }[]>(
      "dashboard.report.list"
    );
    for (const { module } of groups) expect(MODULE_LIST).toContain(module);
    const ids = groups.flatMap(({ reports }) => reports.map(({ id }) => id));
    expect(ids).toHaveLength(19);
    for (const id of ids) {
      const { groupings = [] } = definitionOf(world, id);
      for (const { key } of groupings) report(world, id, {}, key);
    }
  });
});
