import { describe, expect, it } from "vitest";

import { ONE, openShop, tableShop } from "../support/shop";
import type { Row } from "../support/shop";

const PACKAGE = "trace.package";
const RECALL = "trace.recall";
const TODAY = "2026-12-22";

type Node = Readonly<Record<string, unknown>> & {
  readonly level: number;
  readonly lotNo: string | null;
};
type Genealogy = {
  readonly nodes: readonly Node[];
  readonly shipments: readonly Readonly<Record<string, unknown>>[];
};

/** Dough made of flour, loaves made of the dough: neither has an operation. */
const bakery = () => {
  const shop = openShop();
  const lotted = { lot_tracked: true, expiry_kind: "none" };
  const flour = shop.product({ name: "Un", ...lotted });
  const salt = shop.product({ name: "Tuz" });
  const dough = shop.product({ name: "Hamur", type: "semi", ...lotted });
  const loaf = shop.product({ name: "Ekmek", type: "finished", ...lotted });
  shop.recipe({
    product: dough.id,
    components: [
      { product: flour.id, quantity: ONE },
      { product: salt.id, quantity: ONE },
    ],
  });
  shop.recipe({
    product: loaf.id,
    components: [{ product: dough.id, quantity: ONE }],
  });
  shop.stockIn(salt, 100);
  /** Makes goods of a lot; answers the lot that came out. */
  const make = (product: Row, quantity: number, lot: string | null): string => {
    const { id } = shop.save("workorders.order", {
      product: product.id,
      planned_qty: quantity * ONE,
    });
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    const { materials } = shop.call<{ materials: { material: string }[] }>(
      "workorders.detail",
      { order: id }
    );
    shop.call("workorders.issue", {
      order: id,
      lines: materials.map(({ material }, index) => ({
        material,
        lot: index === 0 ? lot : null,
        quantity: quantity * ONE,
      })),
    });
    return shop.call<{ lot: string }>("workorders.receiveOutput", {
      order: id,
      quantity: quantity * ONE,
    }).lot;
  };
  const ship = (product: Row, lot: string, quantity: number, contact: Row) =>
    shop.call<Row>("orders.shipment.post", {
      contact: contact.id,
      date: TODAY,
      lines: [{ product: product.id, lot, quantity: quantity * ONE }],
    });
  const tree = (lot: string, direction: string, depth?: number) =>
    shop.call<Genealogy>("trace.genealogy", {
      lot,
      direction,
      ...(depth === undefined ? {} : { depth }),
    });
  return { shop, flour, salt, dough, loaf, make, ship, tree };
};

describe("a lot's family tree", () => {
  it("goes back to what it was made of and forward to who got it (S01)", () => {
    const { dough, flour, loaf, make, ship, shop, tree } = bakery();
    const customer = shop.firm("Market");
    const source = shop.stockIn(flour, 10, { lot: "UN-1" }) as string;
    const mixed = make(dough, 10, source);
    const [first, second] = [make(loaf, 4, mixed), make(loaf, 6, mixed)];
    ship(loaf, first as string, 3, customer);
    expect(tree(first as string, "back").nodes).toMatchObject([
      { level: 0, name: "Ekmek", order: null, beside: null, quantity: null },
      { level: 1, name: "Hamur", orderCode: "UE-0002", quantity: 4 * ONE },
      { level: 2, name: "Tuz", lot: null, quantity: 10 * ONE },
      { level: 2, name: "Un", lotNo: "UN-1", orderCode: "UE-0001" },
    ]);
    expect(tree(first as string, "back", 1).nodes).toHaveLength(2);
    const { nodes, shipments } = tree(source, "forward");
    expect(nodes.map(({ level }) => level)).toEqual([0, 1, 2, 2]);
    expect(nodes.at(-1)).toMatchObject({ lot: second, quantity: 6 * ONE });
    expect(shipments).toMatchObject([
      { contactName: "Market", quantity: 3 * ONE, unit: "adet" },
    ]);
    expect(
      shop.refusal("trace.genealogy", { lot: "yok", direction: "back" })
    ).toBe("NOT_FOUND");
  });

  it("shows an order whose goods have not come in yet, without a lot", () => {
    const { dough, flour, shop, tree } = bakery();
    const source = shop.stockIn(flour, 10, { lot: "UN-1" }) as string;
    const { id } = shop.save("workorders.order", {
      product: dough.id,
      planned_qty: ONE,
    });
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    const { materials } = shop.call<{ materials: { material: string }[] }>(
      "workorders.detail",
      { order: id }
    );
    shop.call("workorders.issue", {
      order: id,
      lines: [{ material: materials[0]?.material, lot: source, quantity: ONE }],
    });
    expect(tree(source, "forward").nodes.at(-1)).toMatchObject({
      lot: null,
      quantity: null,
      name: "Hamur",
    });
    const recall = shop.call<Row>(`${RECALL}.open`, {
      lot: source,
      reason: "Şüpheli",
    });
    expect(
      shop.call<{ lots: unknown[] }>(`${RECALL}.detail`, { recall: recall.id })
        .lots
    ).toHaveLength(1);
  });
});

describe("a recall (S06)", () => {
  it("lists where a lot went, blocks all of it and closes with what was done", () => {
    const { dough, flour, loaf, make, ship, shop } = bakery();
    const [market, shopkeeper] = ["Market", "Bakkal"].map((name) =>
      shop.firm(name)
    ) as [Row, Row];
    const source = shop.stockIn(flour, 30, { lot: "UN-1" }) as string;
    const made = [make(dough, 10, source), make(dough, 10, source)];
    const bread = make(loaf, 5, made[0] as string);
    ship(loaf, bread, 2, market);
    ship(dough, made[1] as string, 1, shopkeeper);
    const opened = shop.call<Row>(`${RECALL}.open`, {
      lot: source,
      reason: "Yabancı madde",
    });
    expect(opened).toMatchObject({
      code: "GC-0001",
      lot_no: "UN-1",
      product_name: "Un",
      is_open: true,
    });
    const detail = () =>
      shop.call<{
        lots: { state: string; lotNo: string }[];
        shipments: { contactName: string }[];
      }>(`${RECALL}.detail`, { recall: opened.id });
    expect(detail().lots.map(({ lotNo }) => lotNo)[0]).toBe("UN-1");
    expect(detail().lots).toHaveLength(4);
    expect(
      detail()
        .shipments.map(({ contactName }) => contactName)
        .sort()
    ).toEqual(["Bakkal", "Market"]);
    const all = { recall: opened.id };
    expect(shop.call(`${RECALL}.blockAll`, all)).toEqual({ count: 4 });
    expect(shop.call(`${RECALL}.blockAll`, all)).toEqual({ count: 0 });
    expect(new Set(detail().lots.map(({ state }) => state))).toEqual(
      new Set(["blocked"])
    );
    expect(
      shop.call<{ decisions: object[] }>("stock.lot.detail", { lot: bread })
        .decisions[0]
    ).toMatchObject({ note: "GC-0001: Yabancı madde" });
    const found = (query: object) => shop.rows(RECALL, query).length;
    expect(found({ filters: { open: true }, search: "un-1" })).toBe(1);
    expect(found({ filters: { open: false } })).toBe(0);
    expect(shop.refusal(`${RECALL}.close`, all)).toBeTruthy();
    const close = { ...all, resolution: "Hepsi toplandı, imha edildi." };
    expect(shop.call(`${RECALL}.close`, close)).toMatchObject({
      is_open: false,
      resolution: "Hepsi toplandı, imha edildi.",
    });
    expect(shop.refused(`${RECALL}.close`, close).code).toBe("WRONG_STATUS");
    expect(shop.refusal(`${RECALL}.detail`, { recall: "yok" })).toBe(
      "NOT_FOUND"
    );
  });
});

/** Tables and screws to be packed. */
const packing = () => {
  const world = tableShop();
  const { shop, table } = world;
  const lot = shop.stockIn(table, 10, { lot: "M-1" }) as string;
  const box = (values: object = {}) => shop.save(PACKAGE, values);
  const scan = (to: Row, values: object) =>
    shop.call<Row>(`${PACKAGE}.scanIn`, {
      package: to.id,
      quantity: ONE,
      ...values,
    });
  const refusedScan = (to: Row, values: object) =>
    shop.refused(`${PACKAGE}.scanIn`, {
      package: to.id,
      quantity: ONE,
      ...values,
    });
  const step = (name: string, of: Row) =>
    shop.call<Row>(`${PACKAGE}.${name}`, { package: of.id });
  const refusedStep = (name: string, of: Row) =>
    shop.refused(`${PACKAGE}.${name}`, { package: of.id });
  const lines = (of: Row) =>
    shop.call<{ lines: Row[]; boxes: Row[] }>(`${PACKAGE}.detail`, {
      package: of.id,
    });
  return { ...world, lot, box, scan, refusedScan, step, refusedStep, lines };
};

describe("a box", () => {
  it("is filled by scanning a lot or a product, and emptied line by line", () => {
    const { box, lines, lot, refusedScan, scan, screw, shop, table } =
      packing();
    const one = box();
    expect(one).toMatchObject({
      code: "KL-0001",
      kind: "box",
      status: "open",
      contents: null,
    });
    scan(one, { code: "m-1", quantity: 2 * ONE });
    expect(scan(one, { product: table.id, lot })["contents"]).toBe(
      "Masa 3 adet"
    );
    const code = shop.get("catalog.product", screw.id)["code"];
    expect(scan(one, { code })["contents"]).toBe("Masa 3 adet, Vida 1 adet");
    expect(refusedScan(one, { code: "bilinmez" }).fields[0]?.field).toBe(
      "code"
    );
    expect(refusedScan(one, { product: table.id }).fields[0]?.field).toBe(
      "lot"
    );
    expect(shop.rows(PACKAGE, { filters: { status: ["open"] } })).toMatchObject(
      [{ contents: "Masa 3 adet, Vida 1 adet" }]
    );
    const remove = { line: lines(one).lines[1]?.id };
    const recounted = { ...remove, quantity: 4 * ONE };
    expect(
      shop.call<Row>(`${PACKAGE}.setQuantity`, recounted)["contents"]
    ).toBe("Masa 3 adet, Vida 4 adet");
    expect(shop.call<Row>(`${PACKAGE}.removeLine`, remove)["contents"]).toBe(
      "Masa 3 adet"
    );
    expect(shop.refusal(`${PACKAGE}.removeLine`, remove)).toBe("NOT_FOUND");
    expect(shop.refusal(`${PACKAGE}.setQuantity`, recounted)).toBe("NOT_FOUND");
    expect(shop.refusal(`${PACKAGE}:get`, lot)).toBe("NOT_FOUND");
    expect(shop.refusal(`${PACKAGE}.close`, { package: "yok" })).toBe(
      "NOT_FOUND"
    );
  });

  it("asks which lot when a number belongs to two products", () => {
    const { box, refusedScan, shop, top } = packing();
    shop.stockIn(top, 1, { lot: "M-1" });
    expect(refusedScan(box(), { code: "M-1" }).code).toBe("CONFLICT");
  });

  it("stands on a pallet; both are closed before they ship", () => {
    const { box, lines, refusedScan, refusedStep, scan, screw, shop, step } =
      packing();
    const pallet = box({ kind: "pallet" });
    const one = box({ parent: pallet.id });
    const refusedBox = (values: object) =>
      shop.refused(`${PACKAGE}:save`, values).fields[0]?.field;
    expect(refusedBox({ kind: "pallet", parent: pallet.id })).toBe("parent");
    expect(refusedBox({ parent: one.id })).toBe("parent");
    const at = (row: Row) => {
      const { id, version } = shop.get(PACKAGE, row.id);
      return { id, version };
    };
    expect(shop.refused(`${PACKAGE}:remove`, at(pallet)).message).toMatch(
      /üstünde koli var/u
    );
    expect(refusedStep("close", one).message).toMatch(/Boş koli/u);
    scan(one, { product: screw.id });
    expect(shop.refused(`${PACKAGE}:remove`, at(one)).message).toMatch(
      /açık ve boş/u
    );
    expect(refusedStep("close", pallet).message).toMatch(/KL-0002 açık/u);
    step("close", one);
    expect(refusedScan(one, { product: screw.id }).message).toMatch(/kapalı/u);
    expect(
      shop.refused(`${PACKAGE}:save`, { ...at(one), parent: null }).message
    ).toMatch(/Önce yeniden açın/u);
    step("close", pallet);
    expect(lines(pallet).boxes).toMatchObject([
      { code: "KL-0002", contents: "Vida 1 adet" },
    ]);
    step("reopen", one);
    expect(refusedStep("reopen", one).code).toBe("WRONG_STATUS");
    const empty = box();
    expect(shop.save(PACKAGE, { parent: null }, empty)["code"]).toBe("KL-0003");
    shop.call(`${PACKAGE}:remove`, at(empty));
    expect(shop.rows(PACKAGE)).toHaveLength(2);
  });

  it("ships with everything on it and comes back with a cancelled shipment (S01)", () => {
    const { box, lot, scan, screw, shop, step, table } = packing();
    const customer = shop.firm("Yıldız");
    shop.stockIn(screw, 5);
    const pallet = box({ kind: "pallet" });
    const one = box({ parent: pallet.id });
    scan(one, { product: table.id, lot, quantity: 4 * ONE });
    scan(one, { product: screw.id, quantity: 5 * ONE });
    const post = (values: object) => ({
      contact: customer.id,
      date: TODAY,
      ...values,
    });
    const refused = () =>
      shop.refused("orders.shipment.post", post({ packages: [pallet.id] }));
    expect(refused().message).toMatch(/henüz kapatılmadı/u);
    step("close", one);
    step("close", pallet);
    const sent = shop.call<Row>(
      "orders.shipment.post",
      post({ packages: [pallet.id] })
    );
    expect([shop.onHand(table), shop.onHand(screw)]).toEqual([6, 0]);
    expect(
      shop.call<{ packages: object[] }>("orders.shipment.detail", {
        shipment: sent.id,
      }).packages
    ).toMatchObject([
      { code: "KL-0001", kind: "pallet", lines: [] },
      { code: "KL-0002", parent: pallet.id, lines: [{ name: "Masa" }, {}] },
    ]);
    expect(shop.get(PACKAGE, one.id)["status"]).toBe("shipped");
    expect(refused().message).toMatch(/zaten sevk edilmiş/u);
    shop.call("orders.shipment.cancel", { shipment: sent.id, reason: "x" });
    expect(shop.get(PACKAGE, one.id)).toMatchObject({
      status: "closed",
      shipment_number: null,
    });
    expect([shop.onHand(table), shop.onHand(screw)]).toEqual([10, 5]);
  });
});
