import { describe, expect, it } from "vitest";

import { openShop } from "../support/shop";
import type { Row } from "../support/shop";

const at = ({ id, version }: Row) => ({ id, version });

describe("a firm", () => {
  it("is a customer, a supplier or a subcontractor, with no account to show", () => {
    const shop = openShop();
    const kinds = ["customer", "supplier", "subcontractor"].map((kind) =>
      shop.save("party.contact", { name: `Firma ${kind}`, kind })
    );
    expect(kinds.map(({ kind }) => kind)).toEqual([
      "customer",
      "supplier",
      "subcontractor",
    ]);
    expect(
      shop.rows("party.contact", { filters: { kind: ["subcontractor"] } })
    ).toHaveLength(1);
    expect(shop.call("shell.search", { text: "subcon" })).toMatchObject([
      { kind: "contact", subtitle: "Fason firması" },
    ]);
  });

  it("stays while a paper names it", () => {
    const shop = openShop();
    const { engine } = shop;
    const [kept, free] = ["Demir A.Ş.", "Boş Ltd."].map((name) =>
      shop.save("party.contact", { name, kind: "customer" })
    ) as [Row, Row];
    const account = engine.accountOf(kept.id);
    expect(engine.holderOf(account).name).toBe("Demir A.Ş.");
    const product = shop.product();
    engine.store("nonconformity").insert({
      code: "UY-1",
      code_key: "UY-1",
      origin: "customer",
      product_id: product.id,
      account_id: account,
      qty: 1,
      description: "Çizik",
      opened_at: "2026-12-22T09:00:00.000Z",
    });
    expect(shop.refused("party.contact:remove", at(kept)).message).toBe(
      "Bu firma silinemez: uygunsuzluk içinde geçiyor."
    );
    shop.call("party.contact:remove", at(free));
    expect(shop.rows("party.contact")).toHaveLength(1);
    expect(() => engine.accountOf("yok")).toThrow("Firma bulunamadı.");
  });
});

describe("a warehouse", () => {
  it("is one of the program's four or the user's own", () => {
    const shop = openShop();
    const names = (query: object = {}) =>
      shop.rows("stock.warehouse", query).map(({ name }) => name);
    expect(names()).toEqual(["Hammadde", "Karantina", "Mamul", "Üretim"]);
    expect(names({ sort: { field: "name", direction: "desc" } })[0]).toBe(
      "Üretim"
    );
    const [raw] = shop.rows("stock.warehouse", { search: "hamm" });
    expect(shop.refused("stock.warehouse:remove", at(raw!)).message).toMatch(
      /Program bu depoyu kullanıyor/u
    );
    expect(
      shop.save("stock.warehouse", { name: "Ana depo" }, raw)["name"]
    ).toBe("Ana depo");
    const own = shop.save("stock.warehouse", { code: "D2", name: "Arka" });
    shop.call("stock.warehouse:remove", at(own));
    expect(names()).toHaveLength(4);
    const [virtual] = shop.read<{ id: string }>(
      "SELECT id FROM stock_warehouse WHERE kind = 'virtual' LIMIT 1"
    );
    for (const id of [virtual!.id, own.id])
      expect(shop.refusal("stock.warehouse:get", id)).toBe("NOT_FOUND");
  });

  it("is made once: a file opened again has the same four", () => {
    const shop = openShop();
    shop.restart();
    expect(shop.rows("stock.warehouse")).toHaveLength(4);
    expect(
      shop.read("SELECT id FROM product_group WHERE deleted_at IS NULL")
    ).toHaveLength(4);
  });
});

describe("a reason", () => {
  it("has a code to read and stays once it is used", () => {
    const shop = openShop();
    const save = (values: object) => shop.save("shopfloor.reason", values);
    const broken = save({ kind: "downtime", name: "Elektrik kesik" });
    const pause = save({ kind: "downtime", name: "Temizlik", planned: true });
    save({ kind: "scrap", name: "Kırıldı", code: "KIRIK" });
    expect(broken).toMatchObject({ code: "N-0001", planned: false });
    expect(pause["planned"]).toBe(true);
    expect(
      shop
        .rows("shopfloor.reason", { filters: { kind: ["scrap"] } })
        .map((row) => row["code"])
    ).toEqual(["F3", "KIRIK", "F4", "F1", "F2"]);
    const { store } = shop.engine;
    const table = shop.product({ type: "finished" });
    const station = shop.station();
    const recipe = shop.recipe({
      product: table.id,
      components: [{ product: shop.product().id, quantity: 1 }],
    });
    const order = store("work_order").insert({
      code: "UE-1",
      code_key: "UE-1",
      product_id: table.id,
      bom_revision_id: recipe.id,
      planned_qty: 1,
      status: "released",
    });
    // An order past its draft freezes the revision it was made from.
    expect(shop.get("bom.bom", recipe.id)["is_used"]).toBe(true);
    const step = store("wo_operation").insert({
      work_order_id: order.id,
      seq: 1,
      name: "Kesim",
      workcenter_id: station.id,
    });
    store("operation_log").insert({
      operation_id: step.id,
      event: "down_start",
      at: "2026-12-22T09:00:00.000Z",
      reason_id: broken.id,
      source: "screen",
    });
    expect(shop.refused("shopfloor.reason:remove", at(broken)).code).toBe(
      "WRONG_STATUS"
    );
    shop.call("shopfloor.reason:remove", at(pause));
    expect(shop.rows("shopfloor.reason").map(({ id }) => id)).not.toContain(
      pause.id
    );
  });
});

describe("an employee", () => {
  it("has a code on the card, given or made, and stays once named", () => {
    const shop = openShop();
    const save = (values: object, row?: Row) =>
      shop.save("staff.employee", values, row);
    const ali = save({ name: "Ali Usta" });
    const veli = save({ name: "Veli", code: "V1" });
    expect(ali["code"]).toBe("PER-0001");
    expect(veli["code"]).toBe("V1");
    expect(save({ title: "Kalfa" }, veli)).toMatchObject({
      code: "V1",
      title: "Kalfa",
    });
    shop.engine.store("corrective_action").insert({
      code: "DF-1",
      code_key: "DF-1",
      subject: "Ölçü",
      owner_id: ali.id,
      due_on: "2026-12-30",
    });
    expect(shop.refused("staff.employee:remove", at(ali)).code).toBe(
      "WRONG_STATUS"
    );
    const [fresh] = shop.rows("staff.employee", { search: "veli" });
    shop.call("staff.employee:remove", at(fresh!));
    expect(shop.rows("staff.employee")).toHaveLength(1);
  });
});
