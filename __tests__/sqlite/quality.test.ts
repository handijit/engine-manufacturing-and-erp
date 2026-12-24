import { describe, expect, it } from "vitest";

import { minute, ONE, openShop, tableShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const TODAY = "2026-12-22";
const PLAN = "quality.plan";
const FAULT = "quality.nonconformity";
const ACTION = "quality.action";
const INSPECTION = "quality.inspection";

type Value = {
  readonly point: number;
  readonly sample: number;
  readonly kind: string;
};

const DIAMETER = {
  name: "Çap",
  kind: "measure",
  unit: "mm",
  lower_limit: 99_500,
  upper_limit: 100_500,
};
const SURFACE = { name: "Yüzey", kind: "attribute" };

/** Measures every sample of a control: the diameters given, every surface as told. */
const measure = (
  shop: Shop,
  inspection: string,
  diameters: readonly number[],
  isSmooth = true
) =>
  shop.call<{ result: string; nonconformity: string | null }>(
    `${INSPECTION}.complete`,
    {
      inspection,
      readings: shop
        .call<Value[]>(`${INSPECTION}.detail`, { inspection })
        .map(({ kind, point, sample }) =>
          kind === "measure"
            ? {
                point,
                sample,
                value: Math.round((diameters[sample - 1] as number) * ONE),
              }
            : { point, sample, ok: isSmooth }
        ),
    }
  );

/** Rods, looked at when they come: 9,95–10,05 mm and a smooth surface, three samples. */
const rods = (values: object = {}) => {
  const shop = openShop();
  const supplier = shop.firm("Çelik A.Ş.", "supplier");
  const rod = shop.product({
    name: "Çubuk",
    lot_tracked: true,
    expiry_kind: "none",
    purchase_price: 5 * ONE,
    ...values,
  });
  const plan = shop.save(PLAN, {
    name: "Çubuk girişi",
    product: rod.id,
    stage: "incoming",
    sample_count: 3,
    points: [DIAMETER, SURFACE],
  });
  const receive = (...lots: readonly { lotNo?: string; quantity: number }[]) =>
    shop.call<{
      id: string;
      lots: { lot: string; inspection: string | null }[];
    }>("stock.receipt.post", {
      contact: supplier.id,
      date: TODAY,
      lines: lots.map(({ lotNo, quantity }) => ({
        product: rod.id,
        quantity: quantity * ONE,
        ...(lotNo === undefined ? {} : { lotNo }),
      })),
    });
  const waiting = () =>
    shop.rows(INSPECTION, { filters: { result: ["pending"] } });
  const lotOf = (id: string) =>
    shop.engine.stock.lots.get(id as never) as unknown as Row;
  return { shop, supplier, rod, plan, receive, waiting, lotOf };
};

/** A lot of 200 that failed, with its nonconformity. */
const failed = () => {
  const world = rods();
  const got = world.receive({ lotNo: "B", quantity: 200 });
  const [entry] = got.lots as [{ lot: string; inspection: string }];
  const { nonconformity } = measure(
    world.shop,
    entry.inspection,
    [10.01, 10.07, 10]
  );
  return {
    ...world,
    receipt: got.id,
    lot: entry.lot,
    inspection: entry.inspection,
    fault: nonconformity as string,
    decide: (values: object, id = nonconformity as string) =>
      world.shop.call<{ rest: string | null; warnings: string[] }>(
        `${FAULT}.decide`,
        { nonconformity: id, note: "Bakıldı", ...values }
      ),
  };
};

describe("a control plan", () => {
  it("is one for a product, a stage and an operation, and stays once it was used", () => {
    const { plan, receive, rod, shop } = rods();
    expect(shop.get(PLAN, plan.id)).toMatchObject({
      code: "KP-0001",
      product_name: "Çubuk",
      point_count: 2,
      operation_name: null,
      active: true,
      points: [
        { name: "Çap", unit: "mm", lower_limit: 99_500 },
        { name: "Yüzey", unit: null, lower_limit: null, upper_limit: null },
      ],
    });
    const second = { name: "İkinci", product: rod.id, points: [SURFACE] };
    expect(shop.refused(`${PLAN}:save`, second)).toMatchObject({
      code: "CONFLICT",
      message: expect.stringContaining("KP-0001") as string,
    });
    const spare = shop.save(PLAN, { ...second, active: false });
    expect(shop.save(PLAN, { stage: "final" }, spare)["stage"]).toBe("final");
    const step = (operation_name: string) => ({
      ...second,
      stage: "in_process",
      operation_name,
    });
    shop.save(PLAN, step("Kesim"));
    shop.save(PLAN, step("Delme"));
    expect(shop.refused(`${PLAN}:save`, step("KESİM")).code).toBe("CONFLICT");
    expect(shop.refused(`${PLAN}:save`, step("")).code).toBe("INVALID");

    receive({ lotNo: "A", quantity: 1 });
    expect(shop.refused(`${PLAN}:remove`, plan).code).toBe("WRONG_STATUS");
    const last = shop.get(PLAN, spare.id);
    shop.call(`${PLAN}:remove`, { id: last.id, version: last.version });
    expect(shop.rows(PLAN)).toHaveLength(3);
  });

  it("asks a measured point for a limit that can be met", () => {
    const { rod, shop } = rods();
    const withPoint = (point: object) =>
      shop.refused(`${PLAN}:save`, {
        name: "X",
        product: rod.id,
        stage: "final",
        points: [{ ...DIAMETER, ...point }],
      }).fields;
    expect(withPoint({ lower_limit: null, upper_limit: null })).toMatchObject([
      { field: "points", message: "Çap: alt ya da üst sınır yazın." },
    ]);
    expect(withPoint({ lower_limit: 200_000 })).toMatchObject([
      { message: "Çap: alt sınır üst sınırdan büyük olamaz." },
    ]);
  });
});

describe("the control of what comes in (S16)", () => {
  it("frees the lot that passes and holds the one that does not", () => {
    const { lotOf, receive, rod, shop, waiting } = rods();
    const { id: receipt, lots } = receive(
      { lotNo: "A", quantity: 200 },
      { lotNo: "B", quantity: 200 }
    );
    const [a, b] = lots as [
      { lot: string; inspection: string },
      { lot: string; inspection: string },
    ];
    expect(waiting()).toHaveLength(2);
    expect([a, b].map(({ lot }) => lotOf(lot)["status"])).toEqual([
      "quarantine",
      "quarantine",
    ]);
    // Neither is freed by hand while its control waits.
    expect(
      shop.refused("stock.lot.setState", { lot: a.lot, state: "released" })
    ).toMatchObject({ code: "BLOCKED", details: { reason: "inspection" } });

    expect(measure(shop, a.inspection, [9.98, 10.02, 10.04])).toEqual({
      result: "passed",
      nonconformity: null,
    });
    expect(lotOf(a.lot)["status"]).toBe("released");
    const { nonconformity, result } = measure(
      shop,
      b.inspection,
      [10.01, 10.07, 10]
    );
    expect(result).toBe("failed");
    expect(lotOf(b.lot)["status"]).toBe("quarantine");
    expect(shop.get(FAULT, nonconformity as string)).toMatchObject({
      code: "UYG-0001",
      origin: "supplier",
      lot_no: "B",
      quantity: 200 * ONE,
      contact_name: "Çelik A.Ş.",
      inspection: "KK-0002",
      status: "open",
      description: "KK-0002 kaldı: Çap 10,07 (9,95–10,05 mm)",
    });
    expect(
      shop.refused("stock.lot.setState", { lot: b.lot, state: "released" })
    ).toMatchObject({ code: "BLOCKED", details: { reason: "nonconformity" } });

    // What failed is not drawn for an order either.
    const table = shop.product({ name: "Masa", type: "finished" });
    const station = shop.station();
    shop.recipe({
      product: table.id,
      components: [{ product: rod.id, quantity: ONE }],
      operations: [{ name: "Montaj", workcenter: station.id, unit_seconds: 1 }],
    });
    const order = shop.save("workorders.order", {
      product: table.id,
      planned_qty: 10 * ONE,
    });
    shop.call("workorders.release", { order: order.id });
    const [material] = shop.call<{ materials: { material: string }[] }>(
      "workorders.detail",
      { order: order.id }
    ).materials;
    expect(
      shop.refused("workorders.issue", {
        order: order.id,
        lines: [{ material: material?.material, lot: b.lot, quantity: ONE }],
      })
    ).toMatchObject({ code: "BLOCKED", details: { reason: "lotState" } });

    // A completed control does not change: not by its own step, nor in the table itself.
    expect(
      shop.refused(`${INSPECTION}.complete`, {
        inspection: a.inspection,
        readings: [],
      }).code
    ).toBe("DOCUMENT_FINAL");
    expect(() =>
      shop.engine
        .store("inspection")
        .update(a.inspection, shop.get(INSPECTION, a.inspection).version, {
          note: "x",
        })
    ).toThrow(/değişmez/u);
    expect(shop.get(INSPECTION, a.inspection)).toMatchObject({
      result: "passed",
      paper: "MKB2026000000001",
      receipt,
      order: null,
      nonconformity: null,
      stage: "incoming",
    });
    expect(shop.refused(`${INSPECTION}:save`, {}).code).toBe("WRONG_STATUS");
  });

  it("waits for every sample, and says which is missing", () => {
    const { receive, shop } = rods();
    const [entry] = receive({ quantity: 5 }).lots;
    const inspection = entry?.inspection as string;
    const complete = (readings: object[]) =>
      shop.refused(`${INSPECTION}.complete`, { inspection, readings }).message;
    expect(complete([])).toBe("Çap, 1. numune: ölçüsünü yazın.");
    const measured = [1, 2, 3].map((sample) => ({
      point: 1,
      sample,
      value: 100_000,
    }));
    expect(complete(measured)).toBe("Yüzey, 1. numune: uygun mu, seçin.");
    expect(measure(shop, inspection, [10, 10, 10], false).result).toBe(
      "failed"
    );
    expect(shop.rows(FAULT)[0]?.["description"]).toMatch(
      /Yüzey uygun değil; Yüzey/u
    );
    expect(
      shop.refused(`${INSPECTION}.detail`, { inspection: "yok" }).code
    ).toBe("NOT_FOUND");
  });

  it("says a limit of one side, and one piece of a lot that is used up", () => {
    const { plan, receive, rod, shop } = rods();
    shop.save(
      PLAN,
      {
        sample_count: 1,
        points: [
          { ...DIAMETER, unit: null, lower_limit: null },
          { ...DIAMETER, name: "Boy", upper_limit: null },
        ],
      },
      plan
    );
    const [entry] = receive({ quantity: 5 }).lots as [
      { lot: string; inspection: string },
    ];
    shop.call("stock.dispose", {
      product: rod.id,
      lot: entry.lot,
      quantity: 5 * ONE,
      reason: "damaged",
      note: "Kırık",
    });
    shop.call(`${INSPECTION}.complete`, {
      inspection: entry.inspection,
      readings: [
        { point: 1, sample: 1, value: 110_000 },
        { point: 2, sample: 1, value: 90_000 },
      ],
    });
    expect(shop.rows(FAULT)[0]).toMatchObject({
      quantity: ONE,
      description:
        "KK-0001 kaldı: Çap 11 (en çok 10,05); Boy 9 (en az 9,95 mm)",
    });
    expect(
      shop
        .call<{ ok: boolean }[]>(`${INSPECTION}.detail`, {
          inspection: entry.inspection,
        })
        .map(({ ok }) => ok)
    ).toEqual([false, false]);
  });

  it("goes with a receipt that is cancelled", () => {
    const { receive, shop, waiting } = rods();
    const { id } = receive({ quantity: 5 });
    shop.call("stock.receipt.cancel", { id, reason: "Yanlış" });
    expect(waiting()).toEqual([]);
  });

  it("stays for the goods another receipt brought to the same lot", () => {
    const { lotOf, receive, shop, waiting } = rods();
    const first = receive({ lotNo: "L-5", quantity: 100 });
    const second = receive({ lotNo: "L-5", quantity: 50 });
    const [{ inspection, lot }] = first.lots as [
      { inspection: string; lot: string },
    ];
    expect(second.lots[0]?.inspection).toBe(inspection);
    const cancel = (id: string) =>
      shop.call("stock.receipt.cancel", { id, reason: "Yanlış" });
    cancel(first.id);
    expect(waiting().map(({ id }) => id)).toEqual([inspection]);
    // It speaks of the receipt that stands now, and goes with it in turn.
    expect(shop.get(INSPECTION, inspection)["receipt"]).toBe(second.id);
    expect(lotOf(lot)["status"]).toBe("quarantine");
    const third = receive({ lotNo: "L-5", quantity: 20 });
    cancel(third.id);
    expect(waiting()).toHaveLength(1);
    cancel(second.id);
    expect(waiting()).toEqual([]);
  });

  it("frees the goods of the receipt that stands once they pass", () => {
    const { lotOf, receive, shop } = rods();
    const first = receive({ lotNo: "L-5", quantity: 100 });
    receive({ lotNo: "L-5", quantity: 50 });
    shop.call("stock.receipt.cancel", { id: first.id, reason: "Yanlış" });
    const [{ inspection, lot }] = first.lots as [
      { inspection: string; lot: string },
    ];
    measure(shop, inspection, [10, 10, 10]);
    expect(lotOf(lot)["status"]).toBe("released");
  });

  it("speaks of the whole receipt when the product keeps no lots", () => {
    const { receive, shop, waiting } = rods({ lot_tracked: false });
    receive({ quantity: 7 });
    const [control] = waiting();
    expect(control).toMatchObject({ lot_no: null });
    const { nonconformity } = measure(shop, control?.id as string, [1, 1, 1]);
    const id = nonconformity as string;
    expect(shop.get(FAULT, id)).toMatchObject({
      quantity: 7 * ONE,
      lot: null,
      contact_name: "Çelik A.Ş.",
    });
    shop.call(`${FAULT}.decide`, {
      nonconformity: id,
      decision: "accept",
      note: "Olur",
    });
    expect(shop.get(FAULT, id)["status"]).toBe("closed");
  });

  it("is opened by hand too, once for a lot, and can be undone", () => {
    const { plan, shop, rod, waiting } = rods();
    const lot = shop.stockIn(rod, 3, { lot: "E-1" });
    const other = shop.product({ lot_tracked: true, expiry_kind: "none" });
    const wrong = shop.stockIn(other, 1, { lot: "Y-1" });
    const start = (values: object) =>
      shop.call<Row>(`${INSPECTION}.start`, { plan: plan.id, ...values });
    const opened = start({ lot });
    expect(start({ lot }).id).toBe(opened.id);
    expect(start({})["lot"]).toBeNull();
    expect(waiting()).toHaveLength(2);
    expect(
      shop.refused(`${INSPECTION}.start`, { plan: plan.id, lot: wrong }).code
    ).toBe("INVALID");
    expect(shop.refused(`${INSPECTION}.start`, { plan: "yok" }).code).toBe(
      "NOT_FOUND"
    );
    shop.engine.undo.undo();
    expect(waiting()).toHaveLength(1);
    // Of no lot, no receipt and no order: one piece was looked at.
    const { nonconformity } = measure(shop, start({}).id, [1, 1, 1]);
    expect(shop.get(FAULT, nonconformity as string)).toMatchObject({
      quantity: ONE,
      contact_name: null,
    });
  });

  it("holds a blocked lot as it is", () => {
    const { lotOf, plan, rod, shop } = rods();
    const lot = shop.stockIn(rod, 3, { lot: "E-1" }) as string;
    const { id } = shop.call<Row>(`${INSPECTION}.start`, {
      plan: plan.id,
      lot,
    });
    shop.call("stock.lot.setState", {
      lot,
      state: "blocked",
      note: "Geri çağırma",
    });
    measure(shop, id, [1, 1, 1]);
    expect(lotOf(lot)["status"]).toBe("blocked");
  });
});

describe("a nonconformity (S17)", () => {
  it("is scrapped in part and sent back for the rest", () => {
    const { decide, fault, lot, receipt, rod, shop } = failed();
    const { rest } = decide({ decision: "scrap", quantity: 50 * ONE });
    expect(shop.get(FAULT, fault)).toMatchObject({
      quantity: 50 * ONE,
      decision: "scrap",
      status: "closed",
    });
    expect(shop.onHand(rod)).toBe(150);
    decide({ decision: "return_to_supplier" }, rest as string);
    expect(shop.onHand(rod)).toBe(0);
    const sent = shop.get(FAULT, rest as string);
    expect(sent).toMatchObject({
      code: "UYG-0002",
      quantity: 150 * ONE,
      status: "closed",
      decision_note: "Bakıldı",
    });
    const [paper] = shop.rows("stock.return");
    expect(sent["paper"]).toBe(paper?.["number"]);
    expect(
      shop.refused("stock.return.cancel", {
        id: paper?.id,
        reason: "Yanlış",
      }).code
    ).toBe("WRONG_STATUS");
    expect(
      shop.refused("stock.receipt.cancel", { id: receipt, reason: "x" }).code
    ).toBe("WRONG_STATUS");

    // The decision is taken back where it was given; the goods are there again.
    const withdraw = (id: string) =>
      shop.call<Row>(`${FAULT}.withdraw`, {
        nonconformity: id,
        reason: "Yanlış",
      });
    expect(withdraw(rest as string)).toMatchObject({
      status: "open",
      decision: null,
      paper: null,
    });
    expect(withdraw(fault)["status"]).toBe("open");
    expect(shop.onHand(rod)).toBe(200);
    expect(
      (shop.engine.stock.lots.get(lot as never) as { status: string }).status
    ).toBe("quarantine");
    expect(
      shop.refused(`${FAULT}.withdraw`, { nonconformity: fault, reason: "x" })
        .code
    ).toBe("WRONG_STATUS");
  });

  it("is accepted as it is, and the lot is free unless told otherwise", () => {
    const { decide, fault, lot, lotOf, shop } = failed();
    const { rest } = decide({ decision: "accept", quantity: 120 * ONE });
    // The rest still waits for its own decision.
    expect(lotOf(lot)["status"]).toBe("quarantine");
    expect(
      shop.refused(`${FAULT}.decide`, {
        nonconformity: rest,
        decision: "scrap",
        note: "x",
        lotState: "blocked",
        quantity: 81 * ONE,
      })
    ).toMatchObject({
      code: "INVALID",
      message: expect.stringContaining("80") as string,
    });
    decide({ decision: "accept" }, rest as string);
    expect(lotOf(lot)["status"]).toBe("released");
    expect(
      shop.refused(`${FAULT}.decide`, {
        nonconformity: fault,
        decision: "accept",
        note: "x",
      }).code
    ).toBe("WRONG_STATUS");
    shop.call(`${FAULT}.withdraw`, { nonconformity: fault, reason: "Yanlış" });
    expect(lotOf(lot)["status"]).toBe("quarantine");
    decide({ decision: "scrap", quantity: ONE, lotState: "blocked" });
    expect(lotOf(lot)["status"]).toBe("blocked");
    shop.call(`${FAULT}.withdraw`, { nonconformity: fault, reason: "Yanlış" });
    expect(lotOf(lot)["status"]).toBe("blocked");
  });

  it("frees what is left only when nothing of the lot waits any more", () => {
    const { decide, lot, lotOf, shop } = failed();
    expect(
      shop.refused(`${FAULT}.decide`, {
        nonconformity: shop.rows(FAULT)[0]?.id,
        decision: "scrap",
        note: "x",
        quantity: ONE,
        lotState: "released",
      })
    ).toMatchObject({ code: "BLOCKED", details: { reason: "nonconformity" } });
    decide({ decision: "scrap", lotState: "released" });
    expect(lotOf(lot)["status"]).toBe("released");
  });

  it("is reworked and controlled again until it passes", () => {
    const { decide, fault, lot, lotOf, shop, waiting } = failed();
    const status = () => shop.get(FAULT, fault)["status"];
    decide({ decision: "rework" });
    expect(status()).toBe("decided");
    expect(waiting()).toMatchObject([{ lot, paper: "UYG-0001" }]);
    measure(shop, waiting()[0]?.id as string, [1, 1, 1]);
    // Still not right: the same nonconformity is open again, no second one is.
    expect(shop.rows(FAULT)).toHaveLength(1);
    expect(status()).toBe("open");

    decide({ decision: "rework" });
    shop.call(`${FAULT}.withdraw`, { nonconformity: fault, reason: "Dur" });
    expect(waiting()).toEqual([]);
    decide({ decision: "rework" });
    measure(shop, waiting()[0]?.id as string, [10, 10, 10]);
    expect(status()).toBe("closed");
    expect(lotOf(lot)["status"]).toBe("released");
  });

  it("is written by hand, changes while it is open and is removed", () => {
    const { rod, shop, supplier } = rods();
    const lot = shop.stockIn(rod, 5, { lot: "E-1" });
    const other = shop.product();
    const values = {
      origin: "customer",
      product: rod.id,
      quantity: 2 * ONE,
      description: "Paslı",
    };
    expect(
      shop.refused(`${FAULT}:save`, { ...values, product: other.id, lot }).code
    ).toBe("INVALID");
    const made = shop.save(FAULT, { ...values, lot, contact: supplier.id });
    const changed = shop.save(FAULT, { description: "Çok paslı" }, made);
    expect(changed).toMatchObject({
      code: made["code"],
      contact_name: "Çelik A.Ş.",
      unit: "adet",
    });
    // A customer keeps those goods: scrapping them takes nothing out of the warehouse.
    const decide = (decision: string, id = made.id) => ({
      nonconformity: id,
      decision,
      note: "Bakıldı",
    });
    expect(
      shop.refused(`${FAULT}.decide`, decide("return_to_supplier")).code
    ).toBe("INVALID");
    shop.call(`${FAULT}.decide`, decide("scrap"));
    expect(shop.onHand(rod)).toBe(5);
    const closed = shop.get(FAULT, made.id);
    expect(
      shop.refused(`${FAULT}:save`, {
        id: closed.id,
        version: closed.version,
        description: "x",
      }).code
    ).toBe("WRONG_STATUS");
    expect(shop.refused(`${FAULT}:remove`, closed).code).toBe("WRONG_STATUS");

    const second = shop.save(FAULT, values);
    const staff = shop.save("staff.employee", { name: "Ali Usta" });
    const action = shop.save(ACTION, {
      subject: "Pas",
      nonconformity: second.id,
      owner: staff.id,
      due_on: TODAY,
    });
    expect(shop.refused(`${FAULT}:remove`, second).code).toBe("WRONG_STATUS");
    shop.call(`${ACTION}:remove`, { id: action.id, version: action.version });
    shop.call(`${FAULT}:remove`, { id: second.id, version: second.version });
    expect(shop.refused(`${FAULT}.decide`, decide("accept", "yok")).code).toBe(
      "NOT_FOUND"
    );
  });

  it("goes back only to a supplier who is known", () => {
    const { decide, fault, rod, shop, supplier } = failed();
    expect(shop.refused(`${FAULT}:remove`, shop.get(FAULT, fault)).code).toBe(
      "WRONG_STATUS"
    );
    const lot = shop.stockIn(rod, 5, { lot: "E-1" });
    const byHand = (values: object) =>
      shop.save(FAULT, {
        origin: "supplier",
        product: rod.id,
        quantity: ONE,
        description: "Eğri",
        ...values,
      });
    const back = (id: string) =>
      shop.refused(`${FAULT}.decide`, {
        nonconformity: id,
        decision: "return_to_supplier",
        note: "x",
      });
    // Came with no receipt of a firm: nobody to send it to until one is named.
    expect(back(byHand({ lot }).id)).toMatchObject({
      details: { reason: "noSupplier" },
    });
    decide(
      { decision: "return_to_supplier" },
      byHand({ lot, contact: supplier.id }).id
    );
    expect(shop.onHand(rod)).toBe(204);
  });

  it("has no control to wait for without a plan", () => {
    const shop = openShop();
    const made = shop.save(FAULT, {
      origin: "final",
      product: shop.product().id,
      quantity: ONE,
      description: "Çatlak",
    });
    expect(
      shop.refused(`${FAULT}.decide`, {
        nonconformity: made.id,
        decision: "rework",
        note: "x",
      })
    ).toMatchObject({ details: { reason: "noPlan" } });
  });
});

describe("the controls of the workshop", () => {
  const planned = () => {
    const world = tableShop();
    const { shop, table } = world;
    const plan = (values: object) =>
      shop.save(PLAN, {
        name: "Plan",
        product: table.id,
        points: [SURFACE],
        ...values,
      });
    plan({ stage: "in_process", operation_name: "Kesim" });
    plan({ stage: "final" });
    const [top, screw] = [
      shop.stockIn(world.top, 100, { lot: "T-1" }),
      shop.stockIn(world.screw, 400),
    ];
    const order = world.order(10);
    shop.call("workorders.release", { order: order.id });
    const waiting = () =>
      shop.rows(INSPECTION, { filters: { result: ["pending"] } });
    return { ...world, order, screwLot: screw, topLot: top, waiting };
  };

  it("begin with the operation, go when its start is taken back, and never stop the work", () => {
    const { event, order, shop, waiting } = planned();
    const start = event(order.id, 1, "start", { at: minute(0) });
    expect(waiting()).toMatchObject([
      { stage: "in_process", paper: "UE-0001 · Kesim" },
    ]);
    shop.call("shopfloor.event.reverse", { event: start, reason: "Yanlış" });
    expect(waiting()).toEqual([]);
    event(order.id, 1, "start", { at: minute(1) });
    const { nonconformity } = measure(
      shop,
      waiting()[0]?.id as string,
      [],
      false
    );
    expect(shop.get(FAULT, nonconformity as string)).toMatchObject({
      origin: "production",
      quantity: 10 * ONE,
      work_order: "UE-0001",
      lot: null,
    });
    // Half-made pieces are in no warehouse: scrapping them moves no stock.
    shop.call(`${FAULT}.decide`, {
      nonconformity,
      decision: "scrap",
      note: "Atıldı",
    });
    event(order.id, 1, "good", { quantity: 10, at: minute(30) });
  });

  it("hold the finished lot, and go with a cancelled order", () => {
    const { event, order, shop, waiting } = planned();
    event(order.id, 1, "start", { at: minute(0) });
    event(order.id, 1, "good", { quantity: 10, at: minute(1) });
    event(order.id, 2, "start", { at: minute(1) });
    event(order.id, 2, "good", { quantity: 10, at: minute(2) });
    const { inspection, lot, posting } = shop.call<{
      inspection: string;
      lot: string;
      posting: string;
    }>("workorders.receiveOutput", { order: order.id, quantity: 10 * ONE });
    expect(
      (shop.engine.stock.lots.get(lot as never) as { status: string }).status
    ).toBe("quarantine");
    expect(shop.get(INSPECTION, inspection)).toMatchObject({
      stage: "final",
      paper: "UE-0001",
    });
    shop.call("workorders.posting.reverse", { posting, reason: "Yanlış" });
    expect(waiting().map(({ id }) => id)).not.toContain(inspection);

    const second = shop.save("workorders.order", {
      product: order["product"],
      planned_qty: ONE,
    });
    shop.call("workorders.release", { order: second.id });
    event(second.id, 1, "start", { at: minute(3) });
    const before = waiting().length;
    shop.call("workorders.cancel", { order: second.id, reason: "Vazgeçildi" });
    expect(waiting()).toHaveLength(before - 1);
  });
});

describe("a corrective action (S17)", () => {
  it("opens again until its check says it worked", () => {
    let now = Date.parse("2026-12-22T09:00:00.000Z");
    const shop = openShop({ now: () => now });
    const staff = shop.save("staff.employee", { name: "Ali Usta" });
    const made = shop.save(ACTION, {
      subject: "Çap kaçıyor",
      owner: staff.id,
      due_on: "2026-12-24",
    });
    const late = () => shop.rows(ACTION, { filters: { late: true } });
    expect(made).toMatchObject({ code: "DF-0001", is_late: false });
    expect(shop.save(ACTION, { subject: "Çap" }, made)["subject"]).toBe("Çap");
    now += 3 * 86_400_000;
    expect(late()).toHaveLength(1);

    const complete = (doneOn: string) => ({
      action: made.id,
      cause: "Takım aşınmış",
      work: "Takım değişti",
      doneOn,
    });
    const check = (isEffective: boolean, dueOn?: string) => ({
      action: made.id,
      isEffective,
      note: "20 parça ölçüldü",
      checkedOn: "2026-12-25",
      dueOn,
    });
    expect(shop.refused(`${ACTION}.check`, check(true)).code).toBe(
      "WRONG_STATUS"
    );
    expect(
      shop.call<Row>(`${ACTION}.complete`, complete("2026-12-25"))
    ).toMatchObject({ status: "done", done_on: "2026-12-25", is_late: false });
    expect(late()).toEqual([]);
    expect(
      shop.refused(`${ACTION}.complete`, complete("2026-12-25")).code
    ).toBe("WRONG_STATUS");
    const done = shop.get(ACTION, made.id);
    expect(
      shop.refused(`${ACTION}:save`, {
        id: done.id,
        version: done.version,
        subject: "x",
      }).code
    ).toBe("WRONG_STATUS");
    expect(shop.refused(`${ACTION}:remove`, done).code).toBe("WRONG_STATUS");
    expect(shop.refused(`${ACTION}.check`, check(false)).fields).toMatchObject([
      { field: "dueOn" },
    ]);
    expect(
      shop.call<Row>(`${ACTION}.check`, check(false, "2027-01-05"))
    ).toMatchObject({ status: "open", due_on: "2027-01-05", done_on: null });
    shop.engine.undo.undo();
    expect(shop.get(ACTION, made.id)["status"]).toBe("done");
    shop.call(`${ACTION}.check`, check(false, "2027-01-05"));
    shop.call(`${ACTION}.complete`, complete("2026-12-25"));
    expect(shop.call<Row>(`${ACTION}.check`, check(true))).toMatchObject({
      status: "closed",
      check_note: "20 parça ölçüldü",
    });
    expect(
      shop.refused(`${ACTION}.complete`, { ...complete(TODAY), action: "yok" })
        .code
    ).toBe("NOT_FOUND");
  });
});
