import { describe, expect, it } from "vitest";

import { minute, ONE, openShop, tableShop } from "../support/shop";
import type { Row } from "../support/shop";

const RECEIPT = "stock.receipt";
const RETURN = "stock.return";
const TODAY = "2026-12-22";

type Posted = {
  readonly id: string;
  readonly number: string;
  readonly lots: readonly { readonly lot: string; readonly lotNo: string }[];
  readonly warnings: readonly string[];
};

const receiving = () => {
  const shop = openShop();
  const supplier = shop.firm("Orman A.Ş.", "supplier");
  const receive = (values: object) =>
    shop.call<Posted>(`${RECEIPT}.post`, {
      contact: supplier.id,
      date: TODAY,
      ...values,
    });
  const refusedReceipt = (values: object) =>
    shop.refused(`${RECEIPT}.post`, {
      contact: supplier.id,
      date: TODAY,
      ...values,
    });
  const milk = (values: object = {}) =>
    shop.product({
      name: "Süt tozu",
      lot_tracked: true,
      expiry_kind: "best_before",
      ...values,
    });
  return { shop, supplier, receive, refusedReceipt, milk };
};

describe("a receipt", () => {
  it("brings goods in with their lots, dates and prices, and can be cancelled", () => {
    const { milk, receive, shop } = receiving();
    const powder = milk();
    const screw = shop.product({ name: "Vida", purchase_price: 2 * ONE });
    const got = receive({
      dispatchNo: "ORM-12",
      note: "Sabah",
      lines: [
        {
          product: powder.id,
          quantity: 5 * ONE,
          unitPrice: 40 * ONE,
          lotNo: "S-1",
          expiresOn: "2027-06-01",
        },
        { product: powder.id, quantity: ONE, expiresOn: "2027-06-01" },
        { product: screw.id, quantity: 100 * ONE },
      ],
    });
    expect(got).toMatchObject({
      number: "MKB2026000000001",
      lots: [{ lotNo: "S-1" }, { lotNo: "L-0001" }],
    });
    expect(shop.get(RECEIPT, got.id)).toMatchObject({
      dispatch_no: "ORM-12",
      status: "posted",
      line_count: 3,
      order_number: null,
      contact_name: "Orman A.Ş.",
    });
    expect(shop.call(`${RECEIPT}.detail`, { id: got.id })).toMatchObject([
      { lotNo: "S-1", expiresOn: "2027-06-01", unitCost: 40 * ONE },
      { lotNo: "L-0001" },
      { name: "Vida", lot: null, unitCost: 2 * ONE, warehouse: "Hammadde" },
    ]);
    expect(shop.get("catalog.product", powder.id)["purchase_price"]).toBe(
      40 * ONE
    );
    const [lot] = shop.rows("stock.lot", { search: "s-1" });
    expect(lot).toMatchObject({
      lot_no: "S-1",
      supplier_name: "Orman A.Ş.",
      quantity: 5 * ONE,
      state: "released",
      came_on: TODAY,
    });
    const cancel = { id: got.id, reason: "Yanlış firma" };
    expect(shop.call<Row>(`${RECEIPT}.cancel`, cancel)["status"]).toBe(
      "cancelled"
    );
    expect([shop.onHand(powder), shop.onHand(screw)]).toEqual([0, 0]);
    expect(shop.get("stock.lot", lot?.id as string)["state"]).toBe("empty");
  });

  it("holds new lots back when the company checks what comes", () => {
    const { milk, receive, shop } = receiving();
    shop.call("core.settings.save", {
      key: "stock.quarantineReceipts",
      value: true,
    });
    const powder = milk();
    const line = {
      product: powder.id,
      quantity: ONE,
      lotNo: "S-1",
      expiresOn: "2027-06-01",
    };
    const [opened] = receive({ lines: [line] }).lots;
    expect(shop.get("stock.lot", opened?.lot as string)["state"]).toBe(
      "quarantine"
    );
    expect(shop.call("stock.lot.detail", { lot: opened?.lot })).toMatchObject({
      places: [{ name: "Hammadde", quantity: ONE }],
      decisions: [{ to: "quarantine", note: "Mal kabul" }],
    });
    shop.call("stock.lot.setState", { lot: opened?.lot, state: "released" });
    // More of a lot that was freed does not hold it back again.
    receive({ lines: [line] });
    expect(shop.get("stock.lot", opened?.lot as string)).toMatchObject({
      state: "released",
      quantity: 2 * ONE,
    });
  });

  it("wants the lot's date and goods that are known, and stays once they moved on", () => {
    const { milk, receive, refusedReceipt, shop } = receiving();
    const powder = milk();
    expect(
      refusedReceipt({ lines: [{ product: powder.id, quantity: ONE }] })
        .fields[0]?.field
    ).toBe("lines.0.expiresOn");
    expect(
      refusedReceipt({ lines: [{ product: "yok", quantity: ONE }] }).code
    ).toBe("NOT_FOUND");
    expect(refusedReceipt({ lines: [] }).code).toBeTruthy();
    const screw = shop.product();
    const { id } = receive({ lines: [{ product: screw.id, quantity: ONE }] });
    shop.call("stock.dispose", {
      product: screw.id,
      quantity: ONE,
      reason: "damaged",
    });
    expect(
      shop.refused(`${RECEIPT}.cancel`, { id, reason: "x" }).message
    ).toMatch(/depodan çıkmış/u);
    expect(shop.refusal(`${RECEIPT}.detail`, { id: "yok" })).toBe("NOT_FOUND");
  });
});

describe("goods that go back or are thrown away", () => {
  it("return to their supplier with a reason, a paper and a number", () => {
    const { milk, shop, supplier } = receiving();
    const powder = milk({ expiry_kind: "use_by" });
    const screw = shop.product({ purchase_price: ONE });
    const lot = shop.stockIn(powder, 3, {
      lot: "S-9",
      expiresOn: "2026-12-01",
    });
    const give = (values: object) => ({
      contact: supplier.id,
      date: TODAY,
      reason: "use_by",
      lines: [
        { product: powder.id, lot, quantity: 2 * ONE },
        { product: screw.id, quantity: ONE },
      ],
      ...values,
    });
    // Goods past their "son tüketim tarihi" leave this way or not at all.
    const sent = shop.call<Posted>(
      `${RETURN}.post`,
      give({ dispatchNo: "A-1", note: "Telefonla konuşuldu" })
    );
    expect(sent.number).toBe("IAD2026000000001");
    expect(sent.warnings).toHaveLength(1);
    expect(shop.get(RETURN, sent.id)).toMatchObject({
      status: "posted",
      dispatch_no: "A-1",
      line_count: 2,
    });
    expect(shop.get(RETURN, sent.id)["note"]).toMatch(
      /\. Telefonla konuşuldu$/u
    );
    expect(shop.call(`${RETURN}.detail`, { id: sent.id })).toMatchObject([
      { lotNo: "S-9", quantity: 2 * ONE },
      { lot: null },
    ]);
    const setNumber = (dispatchNo: string) =>
      shop.call<Row>(`${RETURN}.setDispatchNo`, { id: sent.id, dispatchNo });
    expect(setNumber("A-2")["dispatch_no"]).toBe("A-2");
    expect(setNumber("")["dispatch_no"]).toBeNull();
    expect(shop.onHand(powder)).toBe(1);
    shop.call(`${RETURN}.cancel`, { id: sent.id, reason: "Almadılar" });
    expect(shop.onHand(powder)).toBe(3);
    const again = shop.call<Posted>(`${RETURN}.post`, give({}));
    expect(shop.get(RETURN, again.id)["note"]).not.toMatch(/\./u);
    for (const line of [
      { product: "yok", quantity: ONE },
      { product: powder.id, lot: "yok", quantity: ONE },
    ])
      expect(shop.refused(`${RETURN}.post`, give({ lines: [line] })).code).toBe(
        "NOT_FOUND"
      );
  });

  it("are disposed of with a reason the ledger keeps", () => {
    const { milk, shop } = receiving();
    const powder = milk({ expiry_kind: "use_by" });
    const lot = shop.stockIn(powder, 3, {
      lot: "S-9",
      expiresOn: "2026-12-01",
    });
    expect(shop.get("stock.lot", lot as string)["is_expired"]).toBe(true);
    const dispose = (quantity: number) => ({
      product: powder.id,
      lot,
      quantity: quantity * ONE,
      reason: "use_by",
      note: "Tutanak 4",
    });
    expect(shop.refused("stock.dispose", dispose(5)).message).toMatch(
      /bu lottan 3 .* var/u
    );
    const [empty] = shop.rows("stock.warehouse", { search: "mamul" });
    const elsewhere = { ...dispose(1), warehouse: empty?.id };
    expect(shop.refused("stock.dispose", elsewhere).message).toMatch(
      /bu lottan 0 /u
    );
    shop.call("stock.dispose", dispose(1));
    shop.call("stock.dispose", dispose(2));
    expect(shop.onHand(powder)).toBe(0);
    const page = shop.call<{ rows: Row[]; total: number }>("stock.movements", {
      lot,
    });
    expect(page.total).toBe(3);
    expect(page.rows[0]).toMatchObject({
      kindLabel: "İmha",
      quantity: -2 * ONE,
      note: "Tutanak 4",
      lotNo: "S-9",
      isReversal: false,
    });
    expect(
      shop.call<{ total: number }>("stock.movements", { product: powder.id })
        .total
    ).toBe(3);
    expect(shop.call<{ total: number }>("stock.movements", {}).total).toBe(3);
  });
});

describe("a lot", () => {
  it("is found by its state, its product, its date and what is past it", () => {
    const { milk, shop } = receiving();
    const powder = milk();
    shop.stockIn(powder, 1, { lot: "S-1", expiresOn: "2026-12-01" });
    const held = shop.stockIn(powder, 1, {
      lot: "S-2",
      expiresOn: "2027-12-01",
    });
    expect(
      shop.refused("stock.lot.setState", { lot: held, state: "blocked" })
        .fields[0]?.field
    ).toBe("note");
    shop.call("stock.lot.setState", {
      lot: held,
      state: "blocked",
      note: "Paket yırtık",
    });
    const found = (filters: object) =>
      shop.rows("stock.lot", { filters }).map((row) => row["lot_no"]);
    expect(found({ state: ["blocked"] })).toEqual(["S-2"]);
    expect(found({ product: [powder.id] })).toHaveLength(2);
    expect(found({ expired: true })).toEqual(["S-1"]);
    expect(
      found({ expires: { from: "2027-01-01", to: "2027-12-31" } })
    ).toEqual(["S-2"]);
    expect(shop.refused("stock.lot:save", { lot_no: "X" }).code).toBe(
      "WRONG_STATUS"
    );
    const { id, version } = shop.get("stock.lot", held as string);
    expect(shop.refused("stock.lot:remove", { id, version }).code).toBe(
      "WRONG_STATUS"
    );
    expect(shop.refusal("stock.lot.detail", { lot: "yok" })).toBe("NOT_FOUND");
  });

  it("is not freed by hand while a control or a decision waits", () => {
    const { milk, shop, supplier } = receiving();
    const powder = milk();
    const lot = shop.stockIn(powder, 1, {
      lot: "S-1",
      expiresOn: "2027-12-01",
    });
    const { accountOf, store } = shop.engine;
    const free = { lot, state: "released" };
    const problem = store("nonconformity").insert({
      code: "UY-1",
      code_key: "UY-1",
      origin: "supplier",
      product_id: powder.id,
      lot_id: lot,
      account_id: accountOf(supplier.id),
      qty: ONE,
      description: "Nemli",
      opened_at: "2026-12-22T09:00:00.000Z",
    });
    expect(shop.refused("stock.lot.setState", free)).toMatchObject({
      code: "BLOCKED",
      details: { reason: "nonconformity" },
    });
    store("nonconformity").remove(problem.id, problem.version);
    shop.call("stock.lot.setState", free);
  });
});

describe("a count", () => {
  it("writes only what differs, lot by lot", () => {
    const { milk, shop } = receiving();
    const powder = milk();
    const [screw, nut, washer] = ["Vida", "Somun", "Pul"].map((name) =>
      shop.product({ name })
    ) as [Row, Row, Row];
    const lot = shop.stockIn(powder, 5, {
      lot: "S-1",
      expiresOn: "2027-12-01",
    });
    shop.stockIn(screw, 10);
    shop.stockIn(nut, 10);
    const [raw] = shop.rows("stock.warehouse", { search: "hammadde" });
    const warehouse = raw?.id;
    expect(shop.call("stock.count.sheet", { warehouse })).toMatchObject([
      { name: "Somun", quantity: 10 * ONE },
      { name: "Süt tozu", lotNo: "S-1", quantity: 5 * ONE },
      { name: "Vida" },
    ]);
    const post = (...lines: object[]) => ({
      warehouse,
      note: "Yıl sonu",
      lines,
    });
    const counted = (product: Row, quantity: number, values = {}) => ({
      product: product.id,
      counted: quantity * ONE,
      ...values,
    });
    expect(
      shop.call(
        "stock.count.post",
        post(
          counted(powder, 4, { lot }),
          counted(screw, 12),
          counted(nut, 10),
          counted(washer, 1)
        )
      )
    ).toEqual({ counted: 4, changed: 3 });
    expect([powder, screw, nut, washer].map(shop.onHand)).toEqual([
      4, 12, 10, 1,
    ]);
    expect(shop.call("stock.count.post", post(counted(nut, 10)))).toEqual({
      counted: 1,
      changed: 0,
    });
    expect(
      shop.refused("stock.count.post", post(counted(powder, 1))).fields[0]
        ?.field
    ).toBe("lines.0.lot");
    expect(
      shop.refused("stock.count.post", post(counted(nut, 1), counted(nut, 2)))
        .message
    ).toMatch(/iki kez/u);
    expect(
      shop.refused("stock.count.post", post({ product: "yok", counted: ONE }))
        .code
    ).toBe("NOT_FOUND");
  });
});

describe("the papers of the movements", () => {
  it("name the work order that took or made the goods", () => {
    const { detail, event, order, shop, table, top } = tableShop();
    const lot = shop.stockIn(top, 5, { lot: "T-1" });
    const { id } = order(1);
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    shop.call("workorders.issue", {
      order: id,
      lines: [
        { material: detail(id).materials[0]?.material, lot, quantity: ONE },
      ],
    });
    for (const seq of [1, 2]) {
      event(id, seq, "start", { at: minute(seq) });
      event(id, seq, "good", { quantity: 1, at: minute(seq + 1) });
    }
    shop.call("workorders.receiveOutput", { order: id, quantity: ONE });
    const last = (product: Row) =>
      shop.call<{ rows: Row[] }>("stock.movements", { product: product.id })
        .rows[0];
    expect(last(top)).toMatchObject({ paper: "UE-0001", order: id });
    expect(last(table)).toMatchObject({ paper: "UE-0001", quantity: ONE });
    expect(shop.rows("stock.lot", { search: "masa" })[0]).toMatchObject({
      work_order: "UE-0001",
      supplier_name: null,
    });
  });
});
