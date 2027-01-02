// What is taken back on a later day stays on its own day and is taken off on that one.
import type { ReportDefinition } from "@handijitcom/report";
import { describe, expect, it } from "vitest";

import { datedReports, SHOWS_NOW } from "../support/past";
import { minute, ONE, tableShop } from "../support/shop";

const FIRST = "2026-12-22";
const NEXT = "2026-12-24";

type Values = Readonly<Record<string, unknown>>;
/** Reports nothing is ever taken back in: a control that is finished stays finished. */
const NEVER_UNDONE: ReadonlySet<string> = new Set(["quality.controls"]);

/** A shop on `FIRST` until its clock is moved, and its reports. */
const twoDays = () => {
  let day = FIRST;
  const world = tableShop({ now: () => Date.parse(`${day}T09:00:00.000Z`) });
  const { shop } = world;
  const definitionOf = (id: string): ReportDefinition =>
    shop.call<{ definition: ReportDefinition }>("dashboard.report.get", { id })
      .definition;
  const rows = (id: string, from: string, to: string): Values[] =>
    shop
      .call<{ rows: { values: Values }[] }>("dashboard.report.page", {
        id,
        request: {
          filters: Object.fromEntries(
            (definitionOf(id).filters ?? [])
              .filter(({ type }) => type === "dateRange")
              .map(({ key }) => [key, { from, to }])
          ),
          limit: 500,
          grouping: null,
        },
      })
      .rows.map(({ values }) => values);
  /** Every column a report adds up, over a period. */
  const sums = (id: string, from: string, to: string): Values => {
    const found = rows(id, from, to);
    return Object.fromEntries(
      definitionOf(id)
        .columns.filter(({ aggregate, total }) =>
          [aggregate, total].includes("sum")
        )
        .map(({ key }) => [
          key,
          found.reduce((sum, row) => sum + Number(row[key]), 0),
        ])
    );
  };
  return {
    ...world,
    rows,
    sums,
    moveTo: (to: string): void => {
      day = to;
    },
  };
};
type World = ReturnType<typeof twoDays>;

/** One order of five, one of them spoilt, with a stop, a disposal and a service; and its undoing. */
const work = (world: World, price = 500) => {
  const { cut, detail, event, order, reason, screw, shop, top } = world;
  const by = { employee: shop.save("staff.employee", { name: "Ali" }).id };
  const scrap = reason("scrap", "Çizik").id;
  const stop = reason("downtime", "Ayar").id;
  const lot = shop.stockIn(top, 10, { lot: "T-1", price });
  shop.stockIn(screw, 100);
  const { id } = order(5);
  shop.call("workorders.release", { order: id });
  const line = detail(id).materials.find(({ name }) => name === "Tabla");
  shop.call("workorders.issue", {
    order: id,
    lines: [{ material: line?.material, lot, quantity: 5 * ONE }],
  });
  const events = (
    [
      [1, "start", 0],
      [1, "good", 30, { quantity: 5 }],
      [1, "finish", 60],
      [2, "start", 60],
      [2, "down_start", 90, { reason: stop }],
      [2, "down_end", 110],
      [2, "good", 120, { quantity: 4 }],
      [2, "scrap", 125, { quantity: 1, reason: scrap }],
      [2, "finish", 180],
    ] as const
  ).map(([seq, name, at, values = {}]) =>
    event(id, seq, name, { ...by, ...values, at: minute(at) })
  );
  shop.call("workorders.receiveOutput", { order: id, quantity: 4 * ONE });
  expect(shop.get("workorders.order", id)["status"]).toBe("closed");
  const fault = shop.save("quality.nonconformity", {
    origin: "final",
    product: screw.id,
    quantity: 3 * ONE,
    description: "Paslı",
  }).id;
  shop.call("quality.nonconformity.decide", {
    nonconformity: fault,
    decision: "scrap",
    note: "Kullanılmaz",
  });
  const saw = shop.save("equipment.equipment", {
    kind: "machine",
    name: "Testere",
    workcenter: cut.id,
    plans: [{ name: "Yağlama", interval: 1, interval_unit: "month" }],
  });
  const [plan] = shop.call<{ plans: { id: string }[] }>("equipment.detail", {
    equipment: saw.id,
  }).plans as [{ id: string }];
  const done = shop.call<{ id: string }>("equipment.maintenance.complete", {
    plan: plan.id,
    doneOn: FIRST,
    work: "Yağlandı",
  });
  return {
    id,
    undo: (): void => {
      const reason = "Yanlış emir";
      const undoPosting = (kind: string): void => {
        const posting = detail(id).postings.find(
          (each) => each.kind === kind && !each.isReversed
        );
        shop.call("workorders.posting.reverse", {
          posting: posting?.id,
          reason,
        });
      };
      undoPosting("output");
      undoPosting("issue");
      for (const each of events.toReversed())
        shop.call("shopfloor.event.reverse", { event: each, reason });
      shop.call("quality.nonconformity.withdraw", {
        nonconformity: fault,
        reason,
      });
      shop.call("equipment.maintenance.cancel", {
        completion: done.id,
        reason,
      });
    },
  };
};

const times = (values: Values, by: number): Values =>
  Object.fromEntries(
    // Never a minus zero.
    Object.entries(values).map(([key, value]) => [key, Number(value) * by + 0])
  );

describe("what is taken back", () => {
  it("on a later day leaves its own day as it was and is taken off on that one", () => {
    const world = twoDays();
    const { moveTo, rows, shop, sums } = world;
    const { undo } = work(world);
    const ids = [
      ...datedReports(shop).map(({ id }) => id),
      "shopfloor.downtime",
    ].filter((id) => !NEVER_UNDONE.has(id));
    const each = <T>(ask: (id: string) => T): Readonly<Record<string, T>> =>
      Object.fromEntries(ids.map((id) => [id, ask(id)]));
    const before = each((id) => rows(id, FIRST, FIRST).length);
    const made = each((id) => sums(id, FIRST, FIRST));
    expect(ids.filter((id) => before[id] === 0)).toEqual([]);

    moveTo(NEXT);
    undo();
    expect(each((id) => rows(id, FIRST, FIRST).length)).toEqual(before);
    expect(each((id) => sums(id, FIRST, FIRST))).toEqual(made);
    expect(ids.filter((id) => rows(id, NEXT, NEXT).length === 0)).toEqual([]);
    expect(each((id) => sums(id, NEXT, NEXT))).toEqual(
      each((id) => times(made[id] as Values, -1))
    );
    expect(each((id) => sums(id, FIRST, NEXT))).toEqual(
      each((id) => times(made[id] as Values, 0))
    );
  });

  it("on its own day was never there", () => {
    const world = twoDays();
    const { rows, shop } = world;
    work(world).undo();
    for (const { id } of datedReports(shop))
      expect(rows(id, FIRST, FIRST), id).toEqual([]);
    expect(rows("shopfloor.downtime", FIRST, FIRST)).toEqual([]);
  });

  it("adds the time an end taken back had cut off on the day it was taken back", () => {
    const world = twoDays();
    const { detail, event, moveTo, order, reason, shop, sums } = world;
    const by = { employee: shop.save("staff.employee", { name: "Ali" }).id };
    const stop = reason("downtime", "Ayar").id;
    const { id } = order(5);
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    const write = (name: string, at?: number, values: object = {}): string =>
      event(id, 1, name, {
        ...by,
        ...values,
        ...(at === undefined ? {} : { at: minute(at) }),
      });
    const undo = (line: string): void => {
      shop.call("shopfloor.event.reverse", { event: line, reason: "Yanlış" });
    };
    const minutes = (report: string, from: string, to: string): unknown =>
      sums(report, from, to)["minutes"];
    write("start", 0);
    write("down_start", 60, { reason: stop });
    const resumed = write("down_end", 90);
    const finished = write("finish", 180);
    expect(minutes("shopfloor.staff", FIRST, FIRST)).toBe(150);
    expect(minutes("shopfloor.downtime", FIRST, FIRST)).toBe(30);

    // It had stopped until the end of the day: ninety minutes go from the work to the stop.
    moveTo("2026-12-23");
    undo(resumed);
    expect(minutes("shopfloor.staff", FIRST, FIRST)).toBe(150);
    expect(minutes("shopfloor.downtime", FIRST, FIRST)).toBe(30);
    expect(minutes("shopfloor.staff", "2026-12-23", "2026-12-23")).toBe(-90);
    expect(minutes("shopfloor.downtime", "2026-12-23", "2026-12-23")).toBe(90);
    expect(
      sums("shopfloor.downtime", "2026-12-23", "2026-12-23")["count"]
    ).toBe(0);

    // Nor had it ended then: it stood until it was finished two days later.
    moveTo(NEXT);
    undo(finished);
    write("finish");
    const days = 2 * 24 * 60;
    expect(minutes("shopfloor.staff", FIRST, NEXT)).toBe(60);
    expect(minutes("shopfloor.staff", FIRST, NEXT)).toBe(
      detail(id).operations[0]?.runMinutes
    );
    expect(minutes("shopfloor.downtime", FIRST, FIRST)).toBe(30);
    expect(minutes("shopfloor.downtime", NEXT, NEXT)).toBe(
      days + 240 - 60 - 120
    );
    expect(minutes("shopfloor.downtime", FIRST, NEXT)).toBe(days + 240 - 60);
  });

  it("closes an order again at its new cost, on the day it is closed", () => {
    const world = twoDays();
    const { detail, moveTo, rows, shop, sums } = world;
    const { id } = work(world);
    const { total } = sums("costing.orders", FIRST, FIRST);
    moveTo(NEXT);
    const posting = detail(id).postings.find(({ kind }) => kind === "output");
    shop.call("workorders.posting.reverse", {
      posting: posting?.id,
      reason: "Yanlış",
    });
    expect(
      rows("costing.orders", NEXT, NEXT).map((row) => [
        row["status_name"],
        row["total"],
        row["unit_cost"],
      ])
    ).toEqual([["Yeniden açıldı", 0 - Number(total), null]]);
    shop.call("workorders.receiveOutput", { order: id, quantity: 4 * ONE });
    const closed = rows("costing.orders", NEXT, NEXT).find(
      (row) => row["status_name"] === "Kapalı"
    );
    expect(closed?.["good"]).toBe(4 * ONE);
    expect(sums("costing.orders", FIRST, FIRST)["total"]).toBe(total);
    expect(sums("costing.orders", FIRST, NEXT)["total"]).toBe(
      closed?.["total"]
    );
  });

  it("reads a unit's cost to the kuruş and leaves what is kept and the sums alone", () => {
    const world = twoDays();
    const { detail, rows } = world;
    const { id } = work(world, 500.01);
    const kept = detail(id).cost;
    const unit = Number(kept?.unit);
    // Kept finer than the kuruş, or this says nothing.
    expect(unit % 100).not.toBe(0);
    const [row] = rows("costing.orders", FIRST, FIRST);
    expect(row?.["unit_cost"]).toBe(Math.round(unit / 100) * 100);
    expect(row?.["total"]).toBe(Math.round(Number(kept?.actual.total) / 100));
    expect(detail(id).cost).toEqual(kept);
  });

  it.each([
    ["under 1 TL as it is", 375, 375],
    ["a hair under 1 TL as it is", 9_999, 9_999],
    ["1 TL as it is", 10_000, 10_000],
    ["over 1 TL down to the kuruş", 10_040, 10_000],
    ["over 1 TL up to the kuruş", 10_060, 10_100],
  ])("reads a unit's cost %s", (_, kept, read) => {
    const { detail, rows, shop } = twoDays();
    shop.call("core.settings.save", { key: "costing.overheadRate", value: 0 });
    const wire = shop.product({ name: "Tel" });
    const pin = shop.product({ name: "Pim", type: "finished" });
    shop.recipe({
      product: pin.id,
      components: [{ product: wire.id, quantity: ONE }],
    });
    shop.stockIn(wire, 10, { price: kept / 10_000 });
    const { id } = shop.save("workorders.order", {
      product: pin.id,
      planned_qty: 10 * ONE,
    });
    shop.call("workorders.release", { order: id });
    shop.call("workorders.issue", {
      order: id,
      lines: [
        { material: detail(id).materials[0]?.material, quantity: 10 * ONE },
      ],
    });
    shop.call("workorders.receiveOutput", { order: id, quantity: 10 * ONE });
    expect(detail(id).cost?.unit).toBe(kept);
    const [row] = rows("costing.orders", FIRST, FIRST);
    expect(row?.["unit_cost"]).toBe(read);
  });

  it("comes off what Bugün says was made", () => {
    const world = twoDays();
    const { moveTo, shop } = world;
    const { undo } = work(world);
    const made = () =>
      shop
        .call<{ produced: { quantity: number }[] }>("dashboard.today")
        .produced.map(({ quantity }) => quantity);
    expect(made()).toEqual([4 * ONE]);
    moveTo(NEXT);
    expect(made()).toEqual([]);
    undo();
    expect(made()).toEqual([-4 * ONE]);
  });

  it("names only reports there are", () => {
    const { shop } = twoDays();
    const ids = new Set(datedReports(shop).map(({ id }) => id));
    expect([...NEVER_UNDONE].filter((id) => !ids.has(id))).toEqual([]);
    expect(SHOWS_NOW).toHaveProperty(["shopfloor.downtime"]);
  });
});
