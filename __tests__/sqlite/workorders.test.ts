import { describe, expect, it } from "vitest";

import { minute, ONE, openShop, tableShop } from "../support/shop";

const ORDER = "workorders.order";

/** A shop with enough of everything for ten tables, and an order for ten released. */
const released = (quantity = 10) => {
  const world = tableShop();
  const lot = world.shop.stockIn(world.top, 20, { lot: "T-1", price: 50 });
  world.shop.stockIn(world.screw, 100, { price: 1 });
  const { id } = world.order(quantity);
  world.shop.call("workorders.release", { order: id });
  return { ...world, id, lot: lot as string };
};

describe("a work order", () => {
  it("is made as a draft with a number, changed and removed", () => {
    const { order, shop } = tableShop();
    const made = order(5, { due_on: "2026-12-20", priority: 2, note: "Acele" });
    expect(made).toMatchObject({
      code: "UE-0001",
      status: "draft",
      product_name: "Masa",
      planned_qty: 5 * ONE,
      revision: 1,
      good_qty: 0,
      is_late: true,
      is_short: true,
    });
    const changed = shop.save(ORDER, { planned_qty: 6 * ONE }, made);
    expect(changed).toMatchObject({ planned_qty: 6 * ONE, note: "Acele" });
    shop.engine.undo.undo();
    expect(shop.get(ORDER, made.id)["planned_qty"]).toBe(5 * ONE);
    expect(
      JSON.stringify(shop.call("shell.search", { text: "masa" }))
    ).toContain("UE-0001 · Masa");
    const now = shop.get(ORDER, made.id);
    shop.call(`${ORDER}:remove`, { id: now.id, version: now.version });
    expect(shop.rows(ORDER)).toEqual([]);
    expect(
      shop.refused(`${ORDER}:save`, {
        product: shop.product().id,
        planned_qty: ONE,
      }).message
    ).toMatch(/yürürlükte reçetesi yok/u);
  });

  it("comes from a list that names its product by code or by name", () => {
    const { shop, table } = tableShop();
    const code = shop.get("catalog.product", table.id)["code"] as string;
    const sheet = (product: string) => ({
      fileName: "emirler.xlsx",
      rows: [[product, "3"]],
      mapping: { product: 0, planned_qty: 1 },
    });
    shop.call(`${ORDER}:import-commit`, sheet(code));
    shop.call(`${ORDER}:import-commit`, sheet("masa"));
    expect(shop.rows(ORDER).map(({ product }) => product)).toEqual([
      table.id,
      table.id,
    ]);
    expect(
      JSON.stringify(shop.call(`${ORDER}:import-preview`, sheet("Sandalye")))
    ).toContain("bulunamadı");
  });

  it("is found by its state, its station, its product and what is wrong with it", () => {
    const { id, mount, order, shop, table } = released();
    const late = order(1, { due_on: "2026-12-01" });
    order(500);
    const found = (filters: object) =>
      shop.rows(ORDER, { filters }).map(({ code }) => code);
    expect(found({ status: ["released"] })).toEqual(["UE-0001"]);
    expect(found({ workcenter: [mount.id] })).toEqual(["UE-0001"]);
    expect(found({ late: true })).toEqual(["UE-0002"]);
    expect(found({ short: true })).toEqual(["UE-0003"]);
    expect(found({ short: false })).toHaveLength(2);
    expect(found({ product: [table.id] })).toHaveLength(3);
    expect(shop.rows(ORDER, { search: "masa" })).toHaveLength(3);
    expect(late["is_late"]).toBe(true);
    expect(shop.get(ORDER, id)["workcenter"]).toBeTruthy();
  });
});

describe("a draft", () => {
  it("says what it needs, and keeps its recipe from being removed", () => {
    const { order, recipe, shop } = tableShop();
    const { id } = order(2);
    const need = () =>
      shop.call<{ name: string }[]>("workorders.availability", { order: id });
    expect(need()).toMatchObject([
      { name: "Tabla", required: 2 * ONE },
      { name: "Vida", required: 8 * ONE },
    ]);
    const { version } = shop.get("bom.bom", recipe.id);
    const at = { id: recipe.id, version };
    expect(shop.refused("bom.bom:remove", at).message).toMatch(/^UE-0001/u);
    const draft = shop.get(ORDER, id);
    shop.call(`${ORDER}:remove`, { id, version: draft.version });
    shop.call("bom.bom:remove", at);
    expect(shop.rows("bom.bom")).toEqual([]);
    expect(shop.refusal(`${ORDER}:get`, recipe.id)).toBe("NOT_FOUND");
  });
});

describe("a release", () => {
  it("copies the recipe in force and holds the materials; a later revision does not touch it", () => {
    const { detail, id, order, recipe, screw, shop, table } = released();
    expect(detail(id).materials).toMatchObject([
      { name: "Tabla", required: 10 * ONE, free: 20 * ONE, missing: 0 },
      { name: "Vida", required: 40 * ONE, free: 100 * ONE, missing: 0 },
    ]);
    expect(detail(id).operations).toMatchObject([
      { name: "Kesim", status: "ready", handed: 10 * ONE },
      { name: "Montaj", status: "waiting", handed: 0 },
    ]);
    const { id: next } = shop.call<{ id: string }>("bom.bom.newRevision", {
      id: recipe.id,
    });
    const draft = shop.get("bom.bom", next);
    const { version } = shop.save(
      "bom.bom",
      {
        product: table.id,
        valid_from: "2026-12-22",
        components: [{ product: screw.id, quantity: ONE }],
        operations: [],
      },
      draft
    );
    shop.call("bom.bom.activate", { id: next, version });
    expect(detail(id).materials).toHaveLength(2);
    const second = order(3);
    shop.call("workorders.release", { order: second.id });
    expect(detail(second.id).materials).toMatchObject([
      // What the first order holds is not there for the second.
      { name: "Vida", required: 3 * ONE, free: 60 * ONE },
    ]);
    expect(shop.get(ORDER, second.id)["revision"]).toBe(2);
    expect(shop.get(ORDER, id)["revision"]).toBe(1);
  });

  it("says which material is short and which machine is broken, and starts", () => {
    const { cut, detail, order, shop } = tableShop();
    const saw = shop.save("equipment.equipment", {
      name: "Testere",
      workcenter: cut.id,
    });
    shop.call("equipment.breakdown:save", {
      equipment: saw.id,
      description: "Motor durdu",
      reported_at: "2026-12-22T06:00:00.000Z",
    });
    const { id } = order(2);
    const warnings = [
      "Eksik malzeme: Tabla 2 adet, Vida 8 adet.",
      "Testere arızalı.",
    ];
    expect(
      shop.call("workorders.release", { order: id, reason: "Yolda" })
    ).toMatchObject({ status: "released", release_note: "Yolda", warnings });
    const other = order(2);
    expect(shop.call("workorders.release", { order: other.id })).toMatchObject({
      release_note: null,
      warnings,
    });
    expect(detail(id).history.map(({ status }) => status)).toEqual([
      "released",
    ]);
    expect(shop.refusal("workorders.release", { order: id })).toBe(
      "WRONG_STATUS"
    );
  });

  it("comes with the order when it is opened and started at once, or neither does", () => {
    const { detail, shop, table } = tableShop();
    const { code, id, warnings } = shop.call<{
      id: string;
      code: string;
      warnings: string[];
    }>("workorders.open", {
      product: table.id,
      planned_qty: 2 * ONE,
      due_on: "2027-01-05",
    });
    expect(code).toBe("UE-0001");
    expect(warnings).toHaveLength(1);
    expect(shop.get(ORDER, id)).toMatchObject({
      status: "released",
      due_on: "2027-01-05",
    });
    expect(detail(id).operations).toHaveLength(2);
    expect(
      shop.refusal("workorders.open", {
        product: shop.product().id,
        planned_qty: ONE,
      })
    ).toBe("INVALID");
    expect(shop.rows(ORDER)).toHaveLength(1);
    // One that is to wait is opened as a draft, and nothing is kept for it.
    const waiting = shop.call<{ id: string; warnings: string[] }>(
      "workorders.open",
      { product: table.id, planned_qty: ONE, isToStart: false }
    );
    expect(waiting.warnings).toEqual([]);
    expect(shop.get(ORDER, waiting.id)["status"]).toBe("draft");
  });

  it("goes back to a draft while nothing was written, and lets the materials go", () => {
    const { detail, event, id, order, shop } = released();
    shop.call("workorders.withdraw", { order: id });
    expect(shop.get(ORDER, id)["status"]).toBe("draft");
    expect(detail(id)).toMatchObject({ operations: [], cost: null });
    const other = order(20);
    expect(detail(other.id).materials[0]).toMatchObject({ free: 20 * ONE });
    shop.call("workorders.release", { order: id });
    event(id, 1, "start");
    expect(shop.refusal("workorders.withdraw", { order: id })).toBe(
      "WRONG_STATUS"
    );
  });

  it("offers an order of its own for a missing part that is made here", () => {
    const { order, screw, shop, top, cut } = tableShop();
    shop.recipe({
      product: top.id,
      components: [{ product: screw.id, quantity: ONE }],
      operations: [{ name: "Kesim", workcenter: cut.id }],
    });
    const { id } = order(3, { due_on: "2027-01-05" });
    const [made] = shop.call<string[]>("workorders.createMissing", {
      order: id,
    });
    expect(shop.get(ORDER, made as string)).toMatchObject({
      product_name: "Tabla",
      planned_qty: 3 * ONE,
      due_on: "2027-01-05",
      status: "draft",
    });
    shop.stockIn(top, 3, { lot: "A" });
    expect(shop.refusal("workorders.createMissing", { order: id })).toBe(
      "INVALID"
    );
  });
});

describe("an issue of materials", () => {
  it("finds a read lot for the operation that still needs it", () => {
    const { cut, detail, mount, order, shop, table, top } = tableShop();
    shop.recipe({
      product: table.id,
      components: [
        { product: top.id, quantity: 6 * ONE, operation: 1 },
        { product: top.id, quantity: 6 * ONE, operation: 2 },
      ],
      operations: [
        { name: "Kesim", workcenter: cut.id },
        { name: "Montaj", workcenter: mount.id },
      ],
    });
    const first = shop.stockIn(top, 100, { lot: "K-1" });
    const second = shop.stockIn(top, 100, { lot: "K-2" });
    const { id } = order(10);
    shop.call("workorders.release", { order: id });
    const [cutting, mounting] = detail(id).materials.map(
      ({ material }) => material
    );
    const found = () =>
      shop.call<{ material: string }>("workorders.issue.find", {
        order: id,
        code: "K-1",
      }).material;
    const issue = (material: unknown, lot: unknown, quantity: number) => ({
      material,
      lot,
      quantity: quantity * ONE,
    });
    expect(found()).toBe(cutting);
    shop.call("workorders.issue", {
      order: id,
      lines: [issue(cutting, first, 60)],
    });
    expect(found()).toBe(mounting);
    shop.call("workorders.issue", {
      order: id,
      lines: [issue(mounting, first, 40), issue(mounting, second, 20)],
    });
    expect(found()).toBe(cutting);
    expect(shop.onHand(top)).toBe(80);
  });

  it("takes the read lot, keeps what is left held, and is taken back whole", () => {
    const { detail, id, lot, shop, top, screw } = released();
    const [material, screws] = detail(id).materials;
    const found = shop.call("workorders.issue.find", {
      order: id,
      code: "t-1",
    });
    expect(found).toMatchObject({
      material: material?.material,
      lot,
      lotNo: "T-1",
      lotQuantity: 20 * ONE,
    });
    expect(
      shop.call("workorders.issue.find", {
        order: id,
        code: shop.get("catalog.product", screw.id)["code"],
      })
    ).toMatchObject({ material: screws?.material, lot: null });
    expect(
      shop.refused("workorders.issue.find", { order: id, code: "X" }).message
    ).toBe("X bu emrin malzemesi değil.");
    const { posting } = shop.call<{ posting: string }>("workorders.issue", {
      order: id,
      lines: [{ material: material?.material, lot, quantity: 4 * ONE }],
    });
    expect(shop.onHand(top)).toBe(16);
    expect(detail(id).materials[0]).toMatchObject({
      issued: 4 * ONE,
      missing: 0,
    });
    expect(detail(id).postings).toMatchObject([
      { id: posting, kind: "issue", lines: [{ lotNo: "T-1" }] },
    ]);
    // Nobody has to say why; the entry says that nobody did.
    shop.call("workorders.posting.reverse", { posting, reason: "" });
    expect(detail(id).postings).toMatchObject([
      { id: posting, reverseReason: "Neden yazılmadı" },
    ]);
    expect(shop.onHand(top)).toBe(20);
    expect(detail(id).materials[0]).toMatchObject({ issued: 0 });
    expect(
      shop.refusal("workorders.posting.reverse", { posting, reason: "x" })
    ).toBe("WRONG_STATUS");
    expect(
      shop.refusal("workorders.posting.reverse", {
        posting: "yok",
        reason: "x",
      })
    ).toBe("NOT_FOUND");
  });

  it("asks for the lot of a tracked material and never takes more than it holds", () => {
    const { detail, id, lot, screw, shop } = released();
    const [tops, screws] = detail(id).materials;
    const issue = (lines: object[]) =>
      shop.refused("workorders.issue", { order: id, lines }).message;
    expect(issue([{ material: tops?.material, quantity: ONE }])).toBe(
      "Tabla lotla izleniyor: lotunu seçin."
    );
    expect(
      issue([
        { material: tops?.material, lot, quantity: 15 * ONE },
        { material: tops?.material, lot, quantity: 6 * ONE },
      ])
    ).toBe("Tabla: bu lottan 5 adet var, 6 adet istendi.");
    expect(issue([{ material: screws?.material, lot, quantity: ONE }])).toBe(
      "T-1 lotu Vida ürününün lotu değil."
    );
    expect(issue([{ material: "yok", quantity: ONE }])).toBe(
      "Malzeme bu emirde yok."
    );
    // Screws are not counted one by one: the shelf goes below zero, and says so.
    const { warnings } = shop.call<{ warnings: string[] }>("workorders.issue", {
      order: id,
      lines: [{ material: screws?.material, quantity: 120 * ONE }],
    });
    expect(warnings).toEqual([
      "Vida: kayıtta 100 adet vardı, 120 adet çıktı; stok 20 adet eksiye düştü.",
    ]);
    expect(shop.onHand(screw)).toBe(-20);
  });

  it("stops at a lot that waits, is blocked or is past its last day", () => {
    const { detail, id, lot, shop } = released();
    const line = {
      order: id,
      lines: [
        { material: detail(id).materials[0]?.material, lot, quantity: ONE },
      ],
    };
    const rules = shop.engine.stock.lots;
    rules.setStatus([lot as never], "quarantine");
    expect(shop.refused("workorders.issue", line)).toMatchObject({
      code: "BLOCKED",
      details: { reason: "lotState", state: "quarantine" },
    });
    expect(detail(id).materials[0]).toMatchObject({ free: 0 });
    expect(detail(id).postings).toEqual([]);
    rules.setStatus([lot as never], "released");
    expect(shop.refusal("workorders.issue", line)).toBeUndefined();
    expect(
      shop.refused("workorders.issue", {
        ...line,
        lines: [{ ...line.lines[0], lot: "yok" }],
      }).message
    ).toBe("Lot bulunamadı.");
  });
});

describe("a lot's own day", () => {
  /** A dough of milk that expired yesterday, kept by the day its card says. */
  const dairy = (kind: "use_by" | "best_before") => {
    const shop = openShop();
    const milk = shop.product({
      name: "Süt",
      lot_tracked: true,
      expiry_kind: kind,
    });
    const dough = shop.product({
      name: "Hamur",
      type: "finished",
      lot_tracked: true,
      expiry_kind: "use_by",
    });
    shop.recipe({
      product: dough.id,
      components: [{ product: milk.id, quantity: ONE }],
    });
    const lot = shop.stockIn(milk, 5, { lot: "S-1", expiresOn: "2026-12-21" });
    const { id } = shop.save(ORDER, {
      product: dough.id,
      planned_qty: 2 * ONE,
    });
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    const { materials } = shop.call<{ materials: { material: string }[] }>(
      "workorders.detail",
      { order: id }
    );
    const issue = {
      order: id,
      lines: [{ material: materials[0]?.material, lot, quantity: ONE }],
    };
    return { shop, issue, id };
  };

  it("never goes into a product past its son tüketim tarihi", () => {
    const { issue, shop } = dairy("use_by");
    expect(
      shop.refused("workorders.issue", { ...issue, reason: "Kokmuyor" })
    ).toMatchObject({
      code: "BLOCKED",
      message:
        "S-1 lotunun son tüketim tarihi geçti (21.12.2026): kullanılamaz ve sevk edilemez. İmha edin ya da tedarikçiye iade edin.",
      details: { reason: "expired" },
    });
  });

  it("goes with a reason past its tavsiye edilen tüketim tarihi", () => {
    const { issue, shop } = dairy("best_before");
    expect(shop.refused("workorders.issue", issue)).toMatchObject({
      code: "INVALID",
      fields: [{ field: "reason" }],
      details: { reason: "bestBefore" },
    });
    expect(
      shop.refusal("workorders.issue", { ...issue, reason: "Tadına bakıldı" })
    ).toBeUndefined();
  });

  it("is asked of the lot an order makes, once", () => {
    const { id, shop } = dairy("best_before");
    const receive = (values: object) => ({
      order: id,
      quantity: ONE,
      ...values,
    });
    expect(shop.refused("workorders.receiveOutput", receive({}))).toMatchObject(
      { fields: [{ field: "expiresOn" }] }
    );
    const first = shop.call("workorders.receiveOutput", {
      ...receive({ expiresOn: "2027-01-10" }),
      lotNo: "H-1",
    });
    expect(first).toMatchObject({ lotNo: "H-1" });
    expect(shop.get(ORDER, id)).toMatchObject({
      status: "in_progress",
      lot_no: "H-1",
      good_qty: ONE,
    });
    expect(shop.call("workorders.receiveOutput", receive({}))).toMatchObject({
      lotNo: "H-1",
    });
    // An order without operations is done when all of it came in.
    expect(shop.get(ORDER, id)["status"]).toBe("completed");
    const [last] = shop.call<{ postings: { id: string }[] }>(
      "workorders.detail",
      { order: id }
    ).postings;
    shop.call("workorders.posting.reverse", {
      posting: last?.id,
      reason: "Fazla",
    });
    expect(shop.get(ORDER, id)["status"]).toBe("in_progress");
  });
});

describe("an order from its first operation to its close", () => {
  it("takes in what the last operation gave, and nothing else", () => {
    const { detail, event, id, lot, reason, shop, table } = released();
    const scrap = reason("scrap", "Çizik").id;
    const receive = (quantity: number, more: object = {}) => ({
      order: id,
      quantity: quantity * ONE,
      ...more,
    });
    shop.call("workorders.issue", {
      order: id,
      lines: [
        {
          material: detail(id).materials[0]?.material,
          lot,
          quantity: 10 * ONE,
        },
      ],
    });
    event(id, 1, "start", { at: minute(0) });
    expect(shop.get(ORDER, id)["status"]).toBe("in_progress");
    event(id, 1, "good", { quantity: 9 });
    event(id, 1, "scrap", { quantity: 1, reason: scrap });
    expect(detail(id).operations[1]).toMatchObject({ status: "ready" });
    expect(
      shop.refused("workorders.receiveOutput", receive(1)).message
    ).toMatch(/Son operasyondan 0 adet sağlam bekliyor/u);
    expect(shop.refused("workorders.close", { order: id }).message).toMatch(
      /Kesim operasyonu sürüyor \(Çalışıyor\)/u
    );
    event(id, 1, "finish");
    event(id, 2, "start");
    const last = event(id, 2, "good", { quantity: 9 });
    event(id, 2, "finish");
    expect(shop.get(ORDER, id)).toMatchObject({
      status: "completed",
      good_qty: 9 * ONE,
      scrap_qty: ONE,
      is_short: false,
    });
    expect(shop.refused("workorders.close", { order: id }).message).toMatch(
      /mamul girmedi/u
    );
    shop.call("workorders.receiveOutput", receive(5));
    expect(shop.refused("workorders.close", { order: id }).message).toBe(
      "Son operasyonda 9 adet sağlam var, depoya 5 adet girdi. Önce kalanı girin."
    );
    expect(
      shop.refused("shopfloor.event.reverse", { event: last, reason: "Yanlış" })
        .message
    ).toBe("Bu sağlamlar depoya girdi. Önce mamul girişini geri alın.");
    expect(
      shop.refused("workorders.cancel", { order: id, reason: "x" }).code
    ).toBe("WRONG_STATUS");
    // Nine and the one spoilt are the ten planned: the last entry closes it.
    expect(shop.call("workorders.receiveOutput", receive(4))).toMatchObject({
      isClosed: true,
      warnings: [],
    });
    expect(shop.onHand(table)).toBe(9);
    const closed = shop.get(ORDER, id);
    expect(closed).toMatchObject({ status: "closed", lot_no: "L-0001" });
    expect(
      shop.refusal(`${ORDER}:save`, {
        id,
        version: closed.version,
        priority: 3,
      })
    ).toBe("WRONG_STATUS");
    expect(shop.refused("workorders.receiveOutput", receive(1)).message).toBe(
      "UE-0001 kapalı; kayıt yazılmaz."
    );
    expect(detail(id).history.map(({ status }) => status)).toEqual([
      "released",
      "in_progress",
      "completed",
      "closed",
    ]);
  });

  it("is opened again with a reason, and only the difference moves", () => {
    const { detail, event, id, shop, table } = released();
    for (const seq of [1, 2]) {
      event(id, seq, "start");
      event(id, seq, "good", { quantity: 10 });
      event(id, seq, "finish");
    }
    // Its lots were not read: it waits for them, or is closed by hand.
    expect(
      shop.call("workorders.receiveOutput", { order: id, quantity: 10 * ONE })
    ).toMatchObject({
      isClosed: false,
      warnings: [
        "Lotu okutulmadı: Tabla. Malzeme çek'ten seçin; emir ondan sonra kapanır.",
      ],
    });
    shop.call("workorders.close", { order: id });
    const before = detail(id).cost;
    expect(shop.refusal("workorders.reopen", { order: id, reason: "" })).toBe(
      "INVALID"
    );
    shop.call("workorders.reopen", { order: id, reason: "Beş tane daha" });
    event(id, 2, "start");
    event(id, 2, "good", { quantity: 5, justification: "Ek parça" });
    event(id, 2, "finish");
    shop.call("workorders.receiveOutput", { order: id, quantity: 5 * ONE });
    shop.call("workorders.close", { order: id });
    expect(shop.onHand(table)).toBe(15);
    expect(detail(id).received).toBe(15 * ONE);
    expect(detail(id).cost?.good).toBe(15 * ONE);
    expect(before?.good).toBe(10 * ONE);
    expect(detail(id).history.at(-3)).toMatchObject({
      status: "in_progress",
      reason: "Beş tane daha",
    });
  });

  it("takes what has no lot by the recipe, as the goods come in, and gives it back with them", () => {
    const { detail, event, id, lot, reason, screw, shop, table } = released();
    const scrap = reason("scrap", "Çizik").id;
    const left = () => shop.onHand(screw);
    const receive = (quantity: number) =>
      shop.call<{ posting: string; isClosed: boolean }>(
        "workorders.receiveOutput",
        { order: id, quantity: quantity * ONE }
      );
    event(id, 1, "start");
    event(id, 1, "good", { quantity: 9 });
    // Spoilt before the screws went in: it took none.
    event(id, 1, "scrap", { quantity: 1, reason: scrap });
    event(id, 1, "finish");
    event(id, 2, "start");
    event(id, 2, "good", { quantity: 4 });
    receive(4);
    expect(left()).toBe(100 - 16);
    event(id, 2, "good", { quantity: 4 });
    event(id, 2, "scrap", { quantity: 1, reason: scrap });
    event(id, 2, "finish");
    const [tops] = detail(id).materials;
    const last = receive(4);
    expect(last.isClosed).toBe(false);
    expect(left()).toBe(100 - 36);
    // The lot read last closes it.
    shop.call("workorders.issue", {
      order: id,
      lines: [{ material: tops?.material, lot, quantity: 10 * ONE }],
    });
    expect(shop.get(ORDER, id)["status"]).toBe("closed");
    // A wrong entry is taken back from the closed order: its screws come back, the order opens.
    shop.call("workorders.posting.reverse", {
      posting: last.posting,
      reason: "Yanlış adet",
    });
    expect(shop.get(ORDER, id)["status"]).toBe("completed");
    expect([left(), shop.onHand(table)]).toEqual([100 - 16, 4]);
    expect(detail(id).history.at(-2)).toMatchObject({
      status: "in_progress",
      reason: "Yanlış adet",
    });
    expect(receive(4).isClosed).toBe(true);
    expect(left()).toBe(100 - 36);
  });

  it("closes without operations as soon as all of it came in", () => {
    const shop = openShop();
    const nail = shop.product({ name: "Çivi" });
    const box = shop.product({ name: "Kasa", type: "finished" });
    shop.recipe({
      product: box.id,
      components: [{ product: nail.id, quantity: 3 * ONE }],
    });
    const { id } = shop.call<{ id: string }>("workorders.open", {
      product: box.id,
      planned_qty: 2 * ONE,
    });
    expect(
      shop.call("workorders.receiveOutput", { order: id, quantity: 2 * ONE })
    ).toMatchObject({
      isClosed: true,
      warnings: [
        "Çivi: kayıtta 0 adet vardı, 6 adet çıktı; stok 6 adet eksiye düştü.",
      ],
    });
    expect(shop.onHand(nail)).toBe(-6);
    expect(shop.get(ORDER, id)["status"]).toBe("closed");
  });

  it("is cancelled with a reason while nothing moved", () => {
    const { detail, id, order, shop } = released();
    shop.call("workorders.cancel", { order: id, reason: "Sipariş iptal" });
    expect(shop.get(ORDER, id)["status"]).toBe("cancelled");
    expect(shop.refusal("workorders.reopen", { order: id, reason: "x" })).toBe(
      "WRONG_STATUS"
    );
    expect(
      shop.refused("workorders.issue.find", { order: id, code: "T-1" }).message
    ).toBe("UE-0001 iptal edildi; kayıt yazılmaz.");
    expect(detail(order(1).id).materials[0]).toMatchObject({ free: 20 * ONE });
    const draft = order(1);
    expect(
      shop.refused("workorders.receiveOutput", {
        order: draft.id,
        quantity: ONE,
      }).message
    ).toMatch(/henüz başlatılmadı/u);
    expect(shop.refusal("workorders.release", { order: "yok" })).toBe(
      "NOT_FOUND"
    );
  });

  it("keeps its product and quantity once released, and is not removed", () => {
    const { id, shop } = released();
    const row = shop.get(ORDER, id);
    expect(
      shop.refusal(`${ORDER}:save`, {
        id,
        version: row.version,
        planned_qty: ONE,
      })
    ).toBe("WRONG_STATUS");
    expect(
      shop.save(ORDER, { due_on: "2027-02-01", priority: 5 }, row)
    ).toMatchObject({ due_on: "2027-02-01", priority: 5 });
    expect(
      shop.refusal(`${ORDER}:remove`, {
        id,
        version: shop.get(ORDER, id).version,
      })
    ).toBe("WRONG_STATUS");
  });

  it("says it when the goods it gave have left already", () => {
    const { detail, event, id, shop, table } = released();
    for (const seq of [1, 2]) {
      event(id, seq, "start");
      event(id, seq, "good", { quantity: 2 });
    }
    shop.call("workorders.receiveOutput", { order: id, quantity: 2 * ONE });
    const { headOf, homeOf, stock } = shop.engine;
    const head = headOf(table.id);
    stock.post(null, [
      {
        variantId: head.variantId,
        warehouseId: homeOf(head),
        lotId: stock.lots.find(table.id as never, "L-0001")?.id as never,
        direction: -1,
        quantity: ONE as never,
        kind: "issue",
      },
    ]);
    expect(
      shop.refused("workorders.posting.reverse", {
        posting: detail(id).postings.find(({ kind }) => kind === "output")?.id,
        reason: "Yanlış",
      }).message
    ).toBe("Girişteki mal depodan çıkmış. Önce çıkışını geri alın.");
  });

  it("does not take a number another lot of the product has", () => {
    const { event, id, shop, table } = released();
    for (const seq of [1, 2]) {
      event(id, seq, "start");
      event(id, seq, "good", { quantity: 2 });
    }
    shop.stockIn(table, 1, { lot: "M-1" });
    expect(
      shop.refusal("workorders.receiveOutput", {
        order: id,
        quantity: ONE,
        lotNo: "m-1",
      })
    ).toBe("CONFLICT");
  });
});

describe("the queue of a station", () => {
  it("is put in order by hand, and an operation not begun moves to another station", () => {
    const { cut, event, id, mount, order, shop } = released();
    const second = order(2, { priority: 9 });
    shop.call("workorders.release", { order: second.id });
    type Queued = { id: string; code: string; seq: number; workcenter: string };
    const at = (station: string) =>
      shop
        .call<Queued[]>("workorders.queue")
        .filter(({ workcenter }) => workcenter === station);
    expect(at(cut.id).map(({ code }) => code)).toEqual(["UE-0002", "UE-0001"]);
    const ids = at(cut.id)
      .map((row) => row.id)
      .reverse();
    shop.call("workorders.queue.reorder", {
      workcenter: cut.id,
      operations: ids,
    });
    expect(at(cut.id).map(({ code }) => code)).toEqual(["UE-0001", "UE-0002"]);
    shop.call("workorders.queue.reorder", {
      workcenter: mount.id,
      operations: [ids[1]],
    });
    expect(at(mount.id).map(({ code }) => code)[0]).toBe("UE-0002");
    event(id, 1, "start");
    expect(
      shop.refused("workorders.queue.reorder", {
        workcenter: mount.id,
        operations: [ids[0]],
      }).message
    ).toBe("Kesim başladı; başka istasyona geçmez.");
    expect(
      shop.refusal("workorders.queue.reorder", {
        workcenter: "yok",
        operations: ids,
      })
    ).toBe("NOT_FOUND");
  });
});
