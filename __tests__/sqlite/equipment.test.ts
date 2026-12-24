import { describe, expect, it } from "vitest";

import { minute, tableShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const TODAY = "2026-12-22";
const CARD = "equipment.equipment";
const FAULT = "equipment.breakdown";

type Detail = {
  readonly plans: readonly {
    id: string;
    nextOn: string | null;
    nextMeter: number | null;
    status: string;
  }[];
  readonly completions: readonly {
    id: string;
    meter: number;
    note: string;
    isCancelled: boolean;
  }[];
};
const detailOf = (shop: Shop, equipment: string) =>
  shop.call<Detail>("equipment.detail", { equipment });
const statusOf = (shop: Shop, ...workcenters: string[]) =>
  shop.call<{ name: string; state: string }[]>("equipment.station.status", {
    workcenters,
  });

/** The table shop with a two-cavity mould at the cutting station, 4.900 strokes old. */
const press = () => {
  const world = tableShop();
  const { cut, shop } = world;
  shop.stockIn(world.top, 1000, { lot: "T-1" });
  shop.stockIn(world.screw, 4000);
  const mould = shop.save(CARD, {
    name: "Kapak kalıbı",
    kind: "mould",
    workcenter: cut.id,
    cavities: 2,
    opening_meter: 4_900,
    plans: [{ name: "Yağlama", meter_every: 5_000, start_meter: 0 }],
  });
  const order = world.order(320);
  shop.call("workorders.release", { order: order.id });
  return { ...world, mould, order };
};

describe("a mould's service (S18)", () => {
  it("comes due by its strokes, moves on once done, and gives a taken back run back", () => {
    const { event, mould, order, reason, shop } = press();
    const card = () => shop.get(CARD, mould.id);
    const due = () => shop.call<object[]>("equipment.due");
    expect(card()).toMatchObject({
      code: "MK-0001",
      meter: 4_900,
      next_meter: 5_000,
      state: "working",
    });
    const scratched = reason("scrap", "Çizik").id;
    event(order.id, 1, "start", { at: minute(0) });
    const good = event(order.id, 1, "good", { quantity: 300, at: minute(9) });
    const scrap = event(order.id, 1, "scrap", {
      quantity: 20,
      reason: scratched,
      at: minute(10),
    });
    expect(card()).toMatchObject({ meter: 5_060, state: "due" });
    expect(due()).toMatchObject([
      { name: "Yağlama", equipmentName: "Kapak kalıbı", meter: 5_060 },
    ]);

    const [plan] = detailOf(shop, mould.id).plans;
    const { id: done } = shop.call<Row>("equipment.maintenance.complete", {
      plan: plan?.id,
      doneOn: TODAY,
      work: "Yağlandı",
      by: "Ali Usta",
    });
    expect(card()).toMatchObject({ next_meter: 10_060, state: "working" });
    expect(due()).toEqual([]);
    expect(detailOf(shop, mould.id).completions).toMatchObject([
      { meter: 5_060, note: "Yağlandı (Ali Usta)", isCancelled: false },
    ]);

    for (const id of [good, scrap])
      shop.call("shopfloor.event.reverse", { event: id, reason: "Yanlış" });
    expect(card()["meter"]).toBe(4_900);

    shop.call("equipment.maintenance.cancel", {
      completion: done,
      reason: "Yapılmamış",
    });
    expect(card()["next_meter"]).toBe(5_000);
    expect(detailOf(shop, mould.id).completions[0]?.isCancelled).toBe(true);
    expect(shop.refused(`${CARD}:remove`, card()).code).toBe("WRONG_STATUS");
    expect(
      shop.refused("equipment.maintenance.complete", {
        plan: plan?.id,
        doneOn: "2026-12-23",
        work: "x",
      }).fields
    ).toMatchObject([{ field: "doneOn" }]);
    expect(
      shop.refused("equipment.maintenance.complete", {
        plan: "yok",
        doneOn: TODAY,
        work: "x",
      }).code
    ).toBe("NOT_FOUND");
    shop.call("equipment.maintenance.complete", {
      plan: plan?.id,
      doneOn: TODAY,
      meter: 4_800,
      work: "Bakıldı",
    });
    expect(card()["next_meter"]).toBe(9_800);
  });

  it("is on one station at a time, and may lie on the shelf", () => {
    const { cut, mould, mount, shop } = press();
    const move = (equipment: string, workcenter: string | null) =>
      shop.call<Row>("equipment.move", { equipment, workcenter });
    const other = shop.save(CARD, { name: "Eski kalıp", kind: "mould" });
    expect(other["state"]).toBe("shelf");
    expect(
      shop.refused("equipment.move", {
        equipment: other.id,
        workcenter: cut.id,
      })
    ).toMatchObject({
      code: "CONFLICT",
      message: "Kesim istasyonunda Kapak kalıbı takılı. Önce onu rafa alın.",
    });
    expect(
      shop.refused(`${CARD}:save`, {
        id: other.id,
        version: other.version,
        workcenter: cut.id,
      }).code
    ).toBe("CONFLICT");
    expect(move(mould.id, null)["state"]).toBe("shelf");
    shop.engine.undo.undo();
    expect(shop.get(CARD, mould.id)["workcenter"]).toBe(cut.id);
    move(mould.id, null);
    expect(move(other.id, cut.id)["workcenter_name"]).toBe("Kesim");
    const machine = shop.save(CARD, { name: "Testere", workcenter: mount.id });
    expect(
      shop.refused("equipment.move", {
        equipment: machine.id,
        workcenter: null,
      }).code
    ).toBe("INVALID");
  });
});

describe("a machine", () => {
  it("counts the hours its station ran, back too", () => {
    const { cut, event, order, shop } = press();
    const saw = shop.save(CARD, { name: "Testere", workcenter: cut.id });
    const spare = shop.save(CARD, {
      name: "Yedek",
      workcenter: cut.id,
      active: false,
    });
    const hours = () => shop.get(CARD, saw.id)["meter"];
    event(order.id, 1, "start", { at: minute(0) });
    const pause = event(order.id, 1, "pause", { at: minute(150) });
    expect(hours()).toBe(2);
    shop.call("shopfloor.event.reverse", { event: pause, reason: "Yanlış" });
    expect(hours()).toBe(0);
    event(order.id, 1, "pause", { at: minute(180) });
    expect(hours()).toBe(3);
    expect(shop.get(CARD, spare.id)).toMatchObject({
      meter: 0,
      state: "retired",
      active: false,
    });
  });

  it("keeps its code and its kind, and one plan of a name", () => {
    const { mount, shop } = tableShop();
    const values = { name: "Testere", workcenter: mount.id };
    const saw = shop.save(CARD, {
      ...values,
      code: "TES-1",
      note: "Yeni",
      in_service_on: "2026-01-10",
      plans: [
        {
          name: "Aylık",
          interval: 1,
          interval_unit: "month",
          start_on: "2026-12-01",
          reminder_days: 15,
        },
        { name: "Saatlik", meter_every: 500 },
      ],
    });
    expect(saw).toMatchObject({
      code: "TES-1",
      note: "Yeni",
      next_on: "2027-01-01",
      next_meter: 500,
      state: "upcoming",
      plans: [
        { name: "Aylık", interval: 1, interval_unit: "month" },
        { name: "Saatlik", meter_every: 500, start_meter: 0 },
      ],
    });
    expect(
      shop.refused(`${CARD}:save`, { ...values, code: "tes-1" }).code
    ).toBe("CONFLICT");
    const change = (next: object) =>
      shop.refused(`${CARD}:save`, {
        id: saw.id,
        version: saw.version,
        ...next,
      });
    expect(change({ kind: "mould" }).code).toBe("INVALID");
    const monthly = { name: "Aylık", interval: 45, interval_unit: "day" };
    expect(change({ plans: [monthly, monthly] }).message).toMatch(/iki kez/u);
    expect(change({ plans: [{ name: "Boş" }] }).code).toBe("INVALID");
    expect(change({ plans: [{ name: "Boş", interval: 3 }] }).code).toBe(
      "INVALID"
    );
    expect(change({ workcenter: null }).code).toBe("INVALID");
    const next = shop.save(CARD, { plans: [monthly] }, saw);
    // The plan of the same name goes on from its own day.
    expect(next).toMatchObject({
      next_on: "2027-01-15",
      next_meter: null,
      plans: [{ name: "Aylık", interval: 45, start_on: "2026-12-01" }],
    });
    shop.engine.undo.undo();
    expect(shop.get(CARD, saw.id)["plans"]).toHaveLength(2);
    const now = shop.get(CARD, saw.id);
    shop.call(`${CARD}:remove`, { id: now.id, version: now.version });
    expect(shop.refused(`${CARD}:get`, saw.id).code).toBe("NOT_FOUND");
    expect(shop.save(CARD, { ...values, code: "TES-1" })["code"]).toBe("TES-1");
  });

  it("keeps what was done when its only plan is renamed", () => {
    const { mould, shop } = press();
    const [plan] = detailOf(shop, mould.id).plans;
    shop.call("equipment.maintenance.complete", {
      plan: plan?.id,
      doneOn: TODAY,
      work: "Yağlandı",
    });
    const card = shop.save(
      CARD,
      { plans: [{ name: "Genel yağlama", meter_every: 5_000 }] },
      shop.get(CARD, mould.id)
    );
    expect(card["plans"]).toMatchObject([{ name: "Genel yağlama" }]);
    const detail = detailOf(shop, mould.id);
    expect(detail.plans.map(({ id }) => id)).toEqual([plan?.id]);
    expect(detail.completions).toMatchObject([{ note: "Yağlandı" }]);
  });

  it("is found by its state, its kind and its station", () => {
    const { cut, mould, mount, shop } = press();
    shop.save(CARD, { name: "Testere", workcenter: mount.id });
    const names = (query: object) =>
      shop.rows(CARD, query).map(({ name }) => name);
    expect(names({})).toEqual(["Kapak kalıbı", "Testere"]);
    expect(names({ sort: { field: "code", direction: "desc" } })).toEqual([
      "Testere",
      "Kapak kalıbı",
    ]);
    expect(names({ filters: { kind: ["machine"] } })).toEqual(["Testere"]);
    expect(names({ filters: { workcenter: [cut.id] } })).toEqual([
      "Kapak kalıbı",
    ]);
    expect(names({ filters: { state: ["faulty"] } })).toEqual([]);
    expect(names({ search: "kapak" })).toEqual(["Kapak kalıbı"]);
    expect(mould["cavities"]).toBe(2);
  });
});

describe("the service of a machine", () => {
  it("is listed by its nearest day and counter, the latest done first", () => {
    const { mount, shop } = tableShop();
    const [saw] = ["Testere", "Matkap"].map((name) =>
      shop.save(CARD, {
        name,
        code: `${name}-1`,
        workcenter: mount.id,
        plans: [
          {
            name: "Yıllık",
            interval: 12,
            interval_unit: "month",
            start_on: "2025-12-01",
          },
          {
            name: "Haftalık",
            interval: 7,
            interval_unit: "day",
            start_on: "2026-12-01",
          },
          { name: "Yağ", meter_every: 500 },
          { name: "Kayış", meter_every: 200, start_meter: 0 },
        ],
      })
    ) as [Row];
    expect(saw).toMatchObject({ next_on: "2026-12-01", next_meter: 200 });
    const due = shop.call<{ nextOn: string }[]>("equipment.due");
    expect(due.map(({ nextOn }) => nextOn)).toEqual([
      "2026-12-01",
      "2026-12-01",
      "2026-12-08",
      "2026-12-08",
    ]);
    const { plans } = detailOf(shop, saw.id);
    for (const doneOn of ["2026-12-10", TODAY])
      shop.call("equipment.maintenance.complete", {
        plan: plans.find(({ nextMeter }) => nextMeter === null)?.id,
        doneOn,
        work: `Bakıldı ${doneOn}`,
      });
    expect(detailOf(shop, saw.id).completions.map(({ note }) => note)).toEqual([
      `Bakıldı ${TODAY}`,
      "Bakıldı 2026-12-10",
    ]);
    expect(shop.refused("equipment.detail", { equipment: "yok" }).code).toBe(
      "NOT_FOUND"
    );
    // A sheet finds the machine by its code.
    shop.call(`${CARD}:import-commit`, {
      fileName: "makineler.xlsx",
      rows: [["testere-1", "Büyük testere", "Makine", "Montaj"]],
      mapping: { code: 0, name: 1, kind: 2, workcenter: 3 },
    });
    expect(shop.get(CARD, saw.id)).toMatchObject({ name: "Büyük testere" });
    expect(shop.get(CARD, saw.id)["plans"]).toHaveLength(4);
  });
});

describe("what comes due by its counter alone", () => {
  it("is listed before what has a day", () => {
    const { mount, shop } = tableShop();
    const machine = (name: string, plan: object) =>
      shop.save(CARD, {
        name,
        workcenter: mount.id,
        opening_meter: 900,
        plans: [{ name: "Yağ", ...plan }],
      });
    machine("Testere", {
      interval: 7,
      interval_unit: "day",
      start_on: "2026-12-01",
    });
    machine("Matkap", { meter_every: 500, start_meter: 0 });
    machine("Pres", { meter_every: 500, start_meter: 0 });
    expect(
      shop
        .call<{ nextOn: string | null }[]>("equipment.due")
        .map(({ nextOn }) => nextOn)
    ).toEqual([null, null, "2026-12-08"]);
  });
});

describe("a breakdown (S19)", () => {
  it("warns of its station and never stops it, until it is put right", () => {
    const { cut, detail, event, mount, order, shop } = press();
    const saw = shop.save(CARD, { name: "Testere", workcenter: cut.id });
    const staff = shop.save("staff.employee", { name: "Ali Usta" });
    const report = (values: object = {}) =>
      shop.save(FAULT, {
        equipment: saw.id,
        description: "Motor ısınıyor",
        reported_at: "2026-12-22T08:00:00.000Z",
        reported_by: staff.id,
        ...values,
      });
    const made = report();
    expect(made).toMatchObject({
      code: "ARZ-0001",
      equipment_name: "Testere",
      workcenter_name: "Kesim",
      is_open: true,
      minutes: null,
    });
    expect(shop.get(CARD, saw.id)["state"]).toBe("faulty");
    expect(statusOf(shop, cut.id)).toMatchObject([
      { name: "Testere", state: "faulty" },
    ]);
    expect(statusOf(shop, mount.id)).toEqual([]);
    expect(statusOf(shop)).toHaveLength(1);
    // The station still takes work.
    event(order.id, 1, "start", { at: minute(0) });
    expect(detail(order.id).operations[0]?.status).toBe("running");

    const second = report({ reported_at: null, reported_by: null });
    const fix = (breakdown: string, values: object = {}) =>
      shop.call<Row>("equipment.breakdown.fix", {
        breakdown,
        work: "Fan değişti",
        ...values,
      });
    expect(
      fix(made.id, { at: "2026-12-22T08:45:00.000Z", by: "Servis" })
    ).toMatchObject({ minutes: 45, is_open: false, fixed_by: "Servis" });
    // Another fault of it is open still.
    expect(shop.get(CARD, saw.id)["state"]).toBe("faulty");
    fix(second.id);
    expect(statusOf(shop, cut.id)).toEqual([]);
    shop.engine.undo.undo();
    expect(shop.get(CARD, saw.id)["state"]).toBe("faulty");
    const open = shop.get(FAULT, second.id);
    shop.call(`${FAULT}:remove`, { id: open.id, version: open.version });
    expect(shop.get(CARD, saw.id)["state"]).toBe("working");
    expect(shop.rows(FAULT, { filters: { open: true } })).toEqual([]);

    const refusedFix = (values: object) =>
      shop.refused("equipment.breakdown.fix", { work: "x", ...values }).code;
    expect(refusedFix({ breakdown: made.id })).toBe("WRONG_STATUS");
    expect(refusedFix({ breakdown: "yok" })).toBe("NOT_FOUND");
    const third = report();
    expect(
      refusedFix({ breakdown: third.id, at: "2026-12-22T07:00:00.000Z" })
    ).toBe("INVALID");
    expect(
      refusedFix({ breakdown: third.id, at: "2026-12-22T19:00:00.000Z" })
    ).toBe("INVALID");
  });

  it("keeps its machine and its place in time", () => {
    const { cut, shop } = press();
    const [saw, drill] = ["Testere", "Matkap"].map((name) =>
      shop.save(CARD, { name, workcenter: cut.id })
    ) as [Row, Row];
    const made = shop.save(FAULT, {
      equipment: saw.id,
      description: "Durdu",
      reported_at: "2026-12-22T08:00:00.000Z",
    });
    shop.call("equipment.breakdown.fix", {
      breakdown: made.id,
      at: "2026-12-22T08:30:00.000Z",
      work: "Kayış",
    });
    const fixed = shop.get(FAULT, made.id);
    const change = (values: object) =>
      shop.refused(`${FAULT}:save`, {
        id: fixed.id,
        version: fixed.version,
        ...values,
      }).code;
    expect(change({ equipment: drill.id })).toBe("INVALID");
    expect(change({ reported_at: "2026-12-22T08:40:00.000Z" })).toBe("INVALID");
    expect(change({ reported_at: "2026-12-23T08:40:00.000Z" })).toBe("INVALID");
    expect(
      shop.save(FAULT, { description: "Kayış koptu" }, fixed)
    ).toMatchObject({ description: "Kayış koptu", minutes: 30 });
    const card = shop.get(CARD, saw.id);
    expect(shop.refused(`${CARD}:remove`, card).code).toBe("WRONG_STATUS");
    // Out of use it stays, whatever is written about it.
    shop.save(CARD, { active: false }, card);
    shop.save(FAULT, { equipment: saw.id, description: "Hurda" });
    expect(shop.get(CARD, saw.id)["state"]).toBe("retired");
  });
});
