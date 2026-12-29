import { describe, expect, it } from "vitest";

import { PAPER_SERIES } from "../../lib/shared/records/papers";
import { ONE, tableShop } from "../support/shop";
import type { Row } from "../support/shop";

const ORDER = "orders.order";
const SHIPMENT = "orders.shipment";
const TODAY = "2026-12-22";

type Progress = {
  readonly line: string;
  readonly ordered: number;
  readonly planned: number;
  readonly made: number;
  readonly madeRate: number;
  readonly shipped: number;
  readonly left: number;
  readonly inStock: number;
  readonly toMake: number;
  readonly workOrders: readonly {
    readonly id: string;
    readonly code: string;
    readonly status: string;
  }[];
};

/** A customer's order for tables, still a draft. */
const ordered = (quantity = 100, values: object = {}) => {
  const world = tableShop();
  const { shop, table } = world;
  const customer = shop.firm("Yıldız Mobilya");
  const order = shop.save(ORDER, {
    contact: customer.id,
    date: TODAY,
    due_on: "2027-01-15",
    lines: [{ product: table.id, quantity: quantity * ONE }],
    ...values,
  });
  const step = (name: string, input: object = {}) =>
    shop.call<Row>(`${ORDER}.${name}`, { order: order.id, ...input });
  const refusedStep = (name: string, input: object = {}) =>
    shop.refused(`${ORDER}.${name}`, { order: order.id, ...input });
  const now = () => shop.get(ORDER, order.id);
  const progress = () =>
    shop.call<Progress[]>("orders.progress", {
      order: order.id,
    })[0] as Progress;
  const ship = (values: object) =>
    shop.call<{ id: string; number: string; warnings: string[] }>(
      `${SHIPMENT}.post`,
      { contact: customer.id, date: TODAY, ...values }
    );
  return { ...world, customer, order, step, refusedStep, now, progress, ship };
};

describe("a customer's order", () => {
  it("is bargained over after its approval too, until it ends", () => {
    const { customer, now, order, refusedStep, shop, step, table } = ordered(2);
    shop.save(
      ORDER,
      {
        contact: customer.id,
        date: TODAY,
        lines: [
          { product: table.id, quantity: 2 * ONE, unit_price: 500 * ONE },
        ],
      },
      order
    );
    step("confirm");
    const { number, total } = now() as unknown as {
      number: string;
      total: number;
    };
    const rate = Math.round(total / 10);
    expect(step("discount", { discount: { rate: 1_000 } })).toMatchObject({
      number,
      total: total - rate,
      discount: rate,
      discount_rate: 1_000,
    });
    expect(step("totals")).toMatchObject({
      subtotal: total - rate,
      discount: rate,
      discountRate: 1_000,
    });
    expect(shop.rows(ORDER).find(({ id }) => id === now().id)).toMatchObject({
      total: total - rate,
      discount: rate,
    });
    // An amount in place of the rate: the list says no rate any more.
    step("discount", { discount: { amount: 5_000 } });
    expect(now()).toMatchObject({ discount: 5_000, discount_rate: null });
    expect(
      refusedStep("discount", { discount: { amount: total + 1 } }).message
    ).toMatch(/aşamaz/u);
    step("discount", { discount: null });
    expect(now()).toMatchObject({ total, discount: null });
    step("cancel", { reason: "Vazgeçildi" });
    expect(
      refusedStep("discount", { discount: { rate: 1_000 } }).message
    ).toMatch(/iptal edildi/u);
  });

  it("is a draft free to change, with the card's price where it says none", () => {
    const { customer, now, order, shop, table } = ordered(2, {
      customer_ref: "PO-7",
      note: "Acele",
    });
    expect(order).toMatchObject({
      number: null,
      status: "draft",
      customer_ref: "PO-7",
      line_count: 1,
      // Nothing is made for it: it may be met from the stock.
      made_rate: null,
      shipped_rate: 0,
      is_late: false,
      total: null,
    });
    const changed = shop.save(
      ORDER,
      {
        lines: [
          {
            product: table.id,
            quantity: 3 * ONE,
            unit_price: 250 * ONE,
          },
        ],
      },
      order
    );
    expect(changed).toMatchObject({
      total: 75_000,
      customer_ref: "PO-7",
      lines: [{ quantity: 3 * ONE, unit_price: 250 * ONE }],
    });
    expect(
      shop.refused(`${ORDER}:save`, {
        id: order.id,
        version: now().version,
        due_on: "2026-12-01",
      }).fields[0]?.field
    ).toBe("due_on");
    for (const lines of [[], [{ product: customer.id, quantity: ONE }]])
      expect(
        shop.refusal(`${ORDER}:save`, {
          contact: customer.id,
          date: TODAY,
          due_on: TODAY,
          lines,
        })
      ).toBeTruthy();
    shop.call(`${ORDER}:remove`, { id: order.id, version: now().version });
    expect(shop.rows(ORDER)).toEqual([]);
    shop.engine.undo.undo();
    expect(shop.rows(ORDER)).toHaveLength(1);
    shop.call(`${ORDER}:remove`, { id: order.id, version: now().version });
    const [{ version }] = shop.read<{ version: number }>(
      "SELECT version FROM commercialdocument_document"
    ) as [{ version: number }];
    expect(
      shop.call<Row>(`${ORDER}:restore`, { id: order.id, version })
    ).toMatchObject({ status: "draft", total: 75_000 });
  });

  it("asks its VAT once at the end, from the card or the company, and keeps what was chosen", () => {
    const { order, refusedStep, shop, step, table } = ordered(2, {});
    type Totals = {
      vat: number;
      payable: number;
      draft: { lines: { id: string; vatRate: number }[] };
    };
    const totals = () => step("totals") as unknown as Totals;
    const lines = (quantity: number) => ({
      lines: [
        { product: table.id, quantity: quantity * ONE, unit_price: 100 * ONE },
      ],
    });
    const priced = shop.save(ORDER, lines(2), order);
    expect(totals()).toMatchObject({ vat: 4_000, payable: 24_000 });
    const { id: line } = totals().draft.lines[0]!;
    const said = { lines: [{ line, vatRate: 1_000 }] };
    const changed = step("vat", said);
    expect(totals()).toMatchObject({ vat: 2_000, payable: 22_000 });
    // More of it is wanted: the rate chosen stays.
    expect(changed.version).toBeGreaterThan(priced.version);
    shop.save(ORDER, lines(4), changed);
    expect(totals()).toMatchObject({ vat: 4_000, payable: 44_000 });
    step("confirm");
    expect(refusedStep("vat", said).code).toBe("WRONG_STATUS");
  });

  it("keeps the reason of a line sold without VAT, the line's own or its card's", () => {
    const { order, shop, step, table } = ordered(1);
    const sample = shop.product({ name: "Numune", vat_rate: 0 });
    const service = shop.product({ name: "Montaj hizmeti" });
    const lines = (quantity: number) => ({
      lines: [table, sample, service].map(({ id }) => ({
        product: id,
        quantity: quantity * ONE,
        unit_price: 100 * ONE,
      })),
    });
    shop.save(ORDER, lines(1), order);
    const read = () =>
      (
        step("totals") as unknown as {
          draft: {
            lines: {
              id: string;
              vatRate: number;
              exemptionCode: string | null;
            }[];
          };
        }
      ).draft.lines;
    const [first] = read();
    // Only the first line is said; the others stay as they are.
    const changed = step("vat", {
      lines: [{ line: first?.id, vatRate: 0, exemptionCode: "301" }],
    });
    const kept = [
      { vatRate: 0, exemptionCode: "301" },
      { vatRate: 0, exemptionCode: null },
      { vatRate: 2_000, exemptionCode: null },
    ];
    expect(read()).toMatchObject(kept);
    shop.save(ORDER, lines(2), changed);
    expect(read()).toMatchObject(kept);
  });

  it("gets its number when approved; then only its termin changes", () => {
    const { now, order, refusedStep, shop, step } = ordered();
    for (const name of ["cancel", "close"])
      expect(refusedStep(name, { reason: "x" }).message).toMatch(/Taslak/u);
    expect(refusedStep("setDueDate", { dueOn: "2027-02-01" }).message).toMatch(
      /formundan/u
    );
    expect(step("confirm")["number"]).toBe("SIP2026000000001");
    expect(now()["status"]).toBe("open");
    const at = { id: order.id, version: now().version };
    expect(shop.refused(`${ORDER}:save`, { ...at, note: "x" }).code).toBe(
      "WRONG_STATUS"
    );
    expect(shop.refused(`${ORDER}:remove`, at).code).toBe("WRONG_STATUS");
    expect(
      refusedStep("setDueDate", { dueOn: "2026-12-01" }).fields[0]?.field
    ).toBe("dueOn");
    expect(step("setDueDate", { dueOn: "2027-02-01" })["due_on"]).toBe(
      "2027-02-01"
    );
    shop.engine.undo.undo();
    expect(now()["due_on"]).toBe("2027-01-15");
    const search = () =>
      JSON.stringify(shop.call("shell.search", { text: "yıldız" }));
    expect(search()).toContain("SIP2026000000001 · Yıldız Mobilya");
    shop.save(ORDER, {
      contact: order["contact"],
      date: TODAY,
      due_on: TODAY,
      lines: order["lines"],
    });
    expect(search()).toContain("Sipariş taslağı · Yıldız Mobilya");
  });

  it("is numbered under the letters chosen in Ayarlar", () => {
    const { now, shop, step } = ordered();
    const series = () => shop.rows("orders.series");
    expect(Object.keys(PAPER_SERIES.fields)).not.toContain("is_e_invoice");
    expect(series().map(({ prefix }) => prefix)).toEqual([
      "IAD",
      "MKB",
      "SAS",
      "SIP",
      "SVK",
    ]);
    shop.save("orders.series", {
      prefix: "YLD",
      name: "Yıldız siparişleri",
      document_type: "sales_order",
      is_default: true,
      is_active: true,
    });
    step("confirm");
    expect(now()["number"]).toMatch(/^YLD2026/);
    expect(
      series().filter(
        (row) =>
          row["document_type"] === "sales_order" && row["is_default"] === true
      )
    ).toHaveLength(1);
  });

  it("is closed and opened again, or cancelled while nothing was sent", () => {
    const { now, refusedStep, step } = ordered();
    step("confirm");
    expect(refusedStep("reopen").code).toBe("WRONG_STATUS");
    expect(step("close", { reason: "Vazgeçti" })["status"]).toBe("closed");
    expect(refusedStep("confirm").message).toMatch(/yeniden açın/u);
    expect(step("reopen")["status"]).toBe("open");
    step("cancel", { reason: "İptal" });
    expect(now()["status"]).toBe("cancelled");
    expect(refusedStep("createWorkOrders").message).toMatch(/iptal edildi/u);
  });

  it("is found by its state, its customer and what is late", () => {
    const { customer, shop, table } = ordered();
    const late = shop.save(ORDER, {
      contact: customer.id,
      date: "2026-12-01",
      due_on: "2026-12-10",
      lines: [{ product: table.id, quantity: ONE }],
    });
    expect(late["is_late"]).toBe(true);
    const found = (filters: object) => shop.rows(ORDER, { filters }).length;
    expect(found({ status: ["draft"] })).toBe(2);
    expect(found({ status: ["open"] })).toBe(0);
    expect(found({ contact: [customer.id] })).toBe(2);
    expect(found({ late: true })).toBe(1);
  });
});

describe("the work orders of an order", () => {
  it("are for what is neither in stock nor being made (S01)", () => {
    const { now, order, progress, refusedStep, shop, step, table } =
      ordered(100);
    shop.stockIn(table, 10, { lot: "M-0" });
    const other = shop.product({ name: "Sehpa", type: "finished" });
    const made = step("createWorkOrders") as unknown as {
      orders: { id: string; code: string }[];
      withoutRecipe: string[];
    };
    expect(made).toMatchObject({
      orders: [{ code: "UE-0001" }],
      withoutRecipe: [],
    });
    expect(
      shop.get("workorders.order", made.orders[0]?.id as string)
    ).toMatchObject({ planned_qty: 90 * ONE, due_on: "2027-01-15" });
    expect(progress()).toMatchObject({
      ordered: 100 * ONE,
      planned: 90 * ONE,
      inStock: 10 * ONE,
      left: 100 * ONE,
      workOrders: [{ code: "UE-0001", status: "draft" }],
    });
    expect(refusedStep("createWorkOrders").message).toMatch(
      /Üretilecek miktar yok/u
    );
    expect(refusedStep("close", { reason: "x" }).message).toContain("UE-0001");
    shop.call("workorders.release", {
      order: made.orders[0]?.id,
      reason: "Deneme",
    });
    expect(now()["status"]).toBe("in_production");
    // A product without a recipe is named, not made; a line that was not picked is left out.
    const mixed = shop.save(ORDER, {
      contact: order["contact"],
      date: TODAY,
      due_on: TODAY,
      lines: [
        { product: other.id, quantity: ONE },
        { product: table.id, quantity: ONE },
      ],
    });
    const lines = shop.call<Progress[]>("orders.progress", { order: mixed.id });
    expect(
      shop.refused(`${ORDER}.createWorkOrders`, {
        order: mixed.id,
        lines: [lines[0]?.line],
      }).message
    ).toMatch(/reçetesi olmayan ürün var: Sehpa/u);
    // Opened and started in one step: what is short is a warning.
    const urgent = shop.save(ORDER, {
      contact: order["contact"],
      date: TODAY,
      due_on: TODAY,
      lines: [{ product: table.id, quantity: 500 * ONE }],
    });
    const started = shop.call<{
      orders: { id: string }[];
      warnings: string[];
    }>(`${ORDER}.createWorkOrders`, { order: urgent.id, isToStart: true });
    expect(started.orders).toHaveLength(1);
    expect(started.warnings).toHaveLength(1);
    expect(
      shop.get("workorders.order", started.orders[0]?.id as string)["status"]
    ).toBe("released");
  });

  it("are asked for again when one closed short of its plan", () => {
    const world = ordered(100);
    const { detail, event, order, progress, reason, ship, shop, step } = world;
    const { table, top } = world;
    const isWaiting = (toMake: number) => {
      expect(progress().toMake).toBe(toMake * ONE);
    };
    isWaiting(100);
    const [made] = (
      step("createWorkOrders", { isToStart: true }) as unknown as {
        orders: { id: string }[];
      }
    ).orders as [{ id: string }];
    isWaiting(0);
    shop.call("workorders.issue", {
      order: made.id,
      lines: [
        {
          material: detail(made.id).materials[0]?.material,
          lot: shop.stockIn(top, 100, { lot: "T-1" }),
          quantity: 100 * ONE,
        },
      ],
    });
    event(made.id, 1, "start");
    event(made.id, 1, "good", { quantity: 100 });
    event(made.id, 1, "finish");
    event(made.id, 2, "start");
    event(made.id, 2, "good", { quantity: 95 });
    event(made.id, 2, "scrap", {
      quantity: 5,
      reason: reason("scrap", "Çizik").id,
    });
    event(made.id, 2, "finish");
    const { lot } = shop.call<{ lot: string }>("workorders.receiveOutput", {
      order: made.id,
      quantity: 95 * ONE,
    });
    expect(shop.get("workorders.order", made.id)["status"]).toBe("closed");
    isWaiting(5);
    ship({
      order: order.id,
      lines: [{ product: table.id, quantity: 95 * ONE, lot }],
    });
    isWaiting(5);
    const [rest] = (
      step("createWorkOrders") as unknown as { orders: { id: string }[] }
    ).orders as [{ id: string }];
    expect(shop.get("workorders.order", rest.id)["planned_qty"]).toBe(5 * ONE);
    isWaiting(0);
  });

  it("count the goods in stock once for two lines of one product", () => {
    const { customer, shop, table } = ordered();
    shop.stockIn(table, 10, { lot: "M-0" });
    const two = shop.save(ORDER, {
      contact: customer.id,
      date: TODAY,
      due_on: TODAY,
      lines: [
        { product: table.id, quantity: 10 * ONE },
        { product: table.id, quantity: 10 * ONE },
      ],
    });
    expect(
      shop
        .call<Progress[]>("orders.progress", { order: two.id })
        .map(({ toMake }) => toMake)
    ).toEqual([0, 10 * ONE]);
  });
});

describe("a shipment", () => {
  it("takes the goods out, fulfils the order line by line, and can be cancelled", () => {
    const { now, order, progress, refusedStep, ship, shop, step, table } =
      ordered(10);
    const lot = shop.stockIn(table, 12, { lot: "M-1" });
    step("confirm");
    expect(now()["status"]).toBe("ready");
    const first = ship({
      order: order.id,
      lines: [{ product: table.id, lot, quantity: 4 * ONE }],
      plate: "34 ABC 12",
      driver: "Ali",
      dispatchNo: "ABC2026000000001",
    });
    expect(first).toMatchObject({ number: "SVK2026000000001", warnings: [] });
    expect(shop.get(SHIPMENT, first.id)).toMatchObject({
      status: "posted",
      plate: "34 ABC 12",
      driver: "Ali",
      dispatch_no: "ABC2026000000001",
      order_number: "SIP2026000000001",
      package_count: 0,
    });
    expect(progress()).toMatchObject({ shipped: 4 * ONE, left: 6 * ONE });
    expect(now()).toMatchObject({ shipped_rate: 4_000, status: "ready" });
    expect(refusedStep("cancel", { reason: "x" }).message).toMatch(
      /siparişi kapatın/u
    );
    // Two more than the order waits for are a line of their own.
    const second = ship({
      order: order.id,
      lines: [{ product: table.id, lot, quantity: 8 * ONE }],
    });
    expect(
      shop.call(`${SHIPMENT}.detail`, { shipment: second.id })
    ).toMatchObject({
      lines: [
        { quantity: 6 * ONE, lotNo: "M-1" },
        { quantity: 2 * ONE, lotNo: "M-1" },
      ],
      packages: [],
    });
    expect(now()["status"]).toBe("shipped");
    const sent = (from: string) =>
      shop.rows(SHIPMENT, { filters: { date: { from, to: "2026-12-31" } } });
    expect(sent(TODAY)).toHaveLength(2);
    expect(sent("2026-12-23")).toEqual([]);
    expect(shop.onHand(table)).toBe(0);
    shop.call(`${SHIPMENT}.setDispatchNo`, {
      shipment: second.id,
      dispatchNo: "B-2",
    });
    expect(shop.get(SHIPMENT, second.id)["dispatch_no"]).toBe("B-2");
    shop.call(`${SHIPMENT}.setDispatchNo`, {
      shipment: second.id,
      dispatchNo: "",
    });
    expect(shop.get(SHIPMENT, second.id)["dispatch_no"]).toBeNull();
    const cancel = { shipment: second.id, reason: "Yanlış adres" };
    expect(shop.call<Row>(`${SHIPMENT}.cancel`, cancel)["status"]).toBe(
      "cancelled"
    );
    expect(shop.onHand(table)).toBe(8);
    expect(now()["status"]).toBe("ready");
    expect(shop.refused(`${SHIPMENT}.cancel`, cancel).message).toMatch(
      /zaten iptal/u
    );
    expect(
      shop.refused(`${SHIPMENT}:save`, {
        contact: order["contact"],
        date: TODAY,
      }).code
    ).toBe("WRONG_STATUS");
  });

  it("puts each product on its own line, and counts a lot named twice once", () => {
    const { customer, order, shop, step, table } = ordered(4);
    const glue = shop.product({ name: "Tutkal" });
    shop.save(
      ORDER,
      {
        lines: [
          { product: glue.id, quantity: ONE },
          { product: table.id, quantity: 4 * ONE },
        ],
      },
      order
    );
    step("confirm");
    const lot = shop.stockIn(table, 5, { lot: "M-1" });
    const post = (...quantities: number[]) => ({
      contact: customer.id,
      date: TODAY,
      order: order.id,
      lines: quantities.map((quantity) => ({
        product: table.id,
        lot,
        quantity: quantity * ONE,
      })),
    });
    expect(
      shop.refused(`${SHIPMENT}.post`, post(3, 2, 1)).fields[0]?.field
    ).toBe("quantity");
    shop.call(`${SHIPMENT}.post`, post(3, 1));
    expect(
      shop.call<Progress[]>("orders.progress", { order: order.id })
    ).toMatchObject([{ left: ONE }, { left: 0, shipped: 4 * ONE }]);
  });

  it("goes without an order, and names what was not on record", () => {
    const { ship, shop } = ordered();
    const glue = shop.product({ name: "Tutkal" });
    const sent = ship({ lines: [{ product: glue.id, quantity: ONE }] });
    expect(sent.warnings).toHaveLength(1);
    expect(shop.get(SHIPMENT, sent.id)["order_number"]).toBeNull();
    expect(shop.onHand(glue)).toBe(-1);
  });

  it("is refused without goods, for another firm's order and for a closed one", () => {
    const { customer, order, shop, step, table } = ordered();
    const other = shop.firm("Başka");
    const post = (values: object) =>
      shop.refused(`${SHIPMENT}.post`, {
        contact: customer.id,
        date: TODAY,
        lines: [{ product: table.id, quantity: ONE }],
        order: order.id,
        ...values,
      });
    expect(post({ lines: [] }).fields[0]?.field).toBe("lines");
    expect(post({ lines: [{ product: "yok", quantity: ONE }] }).code).toBe(
      "NOT_FOUND"
    );
    expect(post({ order: "yok" }).code).toBe("NOT_FOUND");
    expect(post({ contact: other.id }).message).toMatch(/başka bir firmanın/u);
    expect(post({}).message).toMatch(/lotunu seçin/u);
    step("confirm");
    step("close", { reason: "x" });
    expect(post({}).message).toMatch(/kapanmış/u);
  });

  it("stops at a lot that may not leave, and writes nothing (S05)", () => {
    const { order, ship, shop, table } = ordered(5);
    const lot = shop.stockIn(table, 5, { lot: "M-2" });
    const lines = [{ product: table.id, lot, quantity: 5 * ONE }];
    shop.call("stock.lot.setState", { lot, state: "quarantine" });
    expect(
      shop.refused(`${SHIPMENT}.post`, {
        contact: order["contact"],
        date: TODAY,
        lines,
      })
    ).toMatchObject({ code: "BLOCKED", details: { state: "quarantine" } });
    expect(shop.rows(SHIPMENT)).toEqual([]);
    expect(shop.onHand(table)).toBe(5);
    shop.call("stock.lot.setState", { lot, state: "released" });
    ship({ lines });
    expect(shop.onHand(table)).toBe(0);
  });
});
