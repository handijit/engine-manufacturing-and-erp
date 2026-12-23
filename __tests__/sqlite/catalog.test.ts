import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";

const CHANNEL = "catalog.product";

describe("a product", () => {
  it("has a type, a code of its own and its opening stock in its type's warehouse", () => {
    const shop = openShop();
    const board = shop.product({ name: "Sunta", opening_stock: 40 * ONE });
    expect(shop.get(CHANNEL, board.id)).toMatchObject({
      type: "raw",
      code: "U000001",
      unit: "adet",
      on_hand: 40 * ONE,
      lot_tracked: false,
      expiry_kind: null,
      is_critical: false,
    });
    const table = shop.product({
      name: "Masa",
      type: "finished",
      opening_stock: ONE,
    });
    const glue = shop.product({ type: "consumable", opening_stock: ONE });
    const places = shop.read<{ code: string; id: string }>(
      `SELECT w.code, p.id FROM stock_balance b JOIN stock_warehouse w ON w.id = b.warehouse_id
        JOIN product_variant v ON v.id = b.variant_id JOIN product_product p ON p.id = v.product_id`
    );
    expect(new Map(places.map(({ code, id }) => [id, code]))).toEqual(
      new Map([
        [board.id, "HAMMADDE"],
        [table.id, "MAMUL"],
        [glue.id, "HAMMADDE"],
      ])
    );
  });

  it("stands in the warehouse its card names", () => {
    const shop = openShop();
    const store = shop.save("stock.warehouse", { code: "D2", name: "Arka" });
    const paint = shop.product({ warehouse: store.id, opening_stock: ONE });
    expect(paint["warehouse"]).toBe(store.id);
    expect(shop.get("stock.warehouse", store.id)["item_count"]).toBe(1);
    const back = shop.save(CHANNEL, { warehouse: null }, paint);
    expect(back["warehouse"]).toBeNull();
  });

  it("is asked which day its lots carry, with no answer taken for granted", () => {
    const shop = openShop();
    const flour = { name: "Un", type: "raw", lot_tracked: true };
    const { code, fields } = shop.refused(`${CHANNEL}:save`, flour);
    expect(code).toBe("INVALID");
    expect(fields.map(({ field }) => field)).toEqual(["expiry_kind"]);
    for (const kind of ["none", "use_by", "best_before"])
      expect(
        shop.product({ ...flour, name: kind, expiry_kind: kind })["expiry_kind"]
      ).toBe(kind);
  });

  it("does not take a lot's stock without its number, nor opening stock twice", () => {
    const shop = openShop();
    const refusal = shop.refused(`${CHANNEL}:save`, {
      name: "Un",
      type: "raw",
      lot_tracked: true,
      expiry_kind: "none",
      opening_stock: ONE,
    });
    expect(refusal.message).toMatch(/Mal kabul/u);
    const { id, version } = shop.product({ opening_stock: ONE });
    expect(
      shop.refused(`${CHANNEL}:save`, { id, version, opening_stock: ONE }).code
    ).toBe("WRONG_STATUS");
  });

  it("is measured in a second unit, given whole or not at all", () => {
    const shop = openShop();
    const screw = shop.product({
      second_unit: "koli",
      second_factor: 100 * ONE,
    });
    expect(screw).toMatchObject({
      second_unit: "koli",
      second_factor: 100 * ONE,
    });
    const asked = (values: object) =>
      shop
        .refused(`${CHANNEL}:save`, { name: "Vida", type: "raw", ...values })
        .fields.map(({ field }) => field);
    expect(asked({ second_unit: "koli" })).toEqual(["second_factor"]);
    expect(asked({ second_factor: ONE })).toEqual(["second_unit"]);
    expect(asked({ second_unit: "adet", second_factor: ONE })).toEqual([
      "second_unit",
    ]);
    expect(
      shop.save(CHANNEL, { second_unit: null, second_factor: null }, screw)
    ).toMatchObject({ second_unit: null, second_factor: null });
  });

  it("is found by its type and by what is short of it", () => {
    const shop = openShop();
    const low = shop.product({ name: "Vida", critical: 10 * ONE });
    shop.product({ name: "Masa", type: "finished", critical: 5 * ONE });
    shop.product({ name: "Tutkal", critical: ONE, opening_stock: 9 * ONE });
    const names = (filters: object) =>
      shop.rows(CHANNEL, { filters }).map(({ name }) => name);
    expect(names({})).toEqual(["Masa", "Tutkal", "Vida"]);
    expect(names({ type: ["raw"] })).toEqual(["Tutkal", "Vida"]);
    expect(names({ critical: true })).toEqual(["Masa", "Vida"]);
    expect(names({ critical: true, type: ["raw"] })).toEqual(["Vida"]);
    expect(shop.get(CHANNEL, low.id)["is_critical"]).toBe(true);
    const cleared = shop.save(CHANNEL, { critical: null }, low);
    expect(cleared).toMatchObject({ critical: null, is_critical: false });
    expect(shop.call("shell.search", { text: "vida" })).toMatchObject([
      { kind: "product", id: low.id, subtitle: "Hammadde · U000001" },
    ]);
  });

  it("stays while a recipe needs it", () => {
    const shop = openShop();
    const board = shop.product();
    const table = shop.product({ type: "finished" });
    shop.save("bom.bom", {
      product: table.id,
      valid_from: "2026-12-22",
      components: [{ product: board.id, quantity: ONE }],
    });
    const remove = ({ id, version }: typeof board) =>
      shop.refused(`${CHANNEL}:remove`, { id, version }).message;
    expect(remove(board)).toMatch(/reçete içinde/u);
    expect(remove(table)).toMatch(/reçete içinde/u);
    const { id, version } = shop.product();
    shop.call(`${CHANNEL}:remove`, { id, version });
    expect(shop.rows(CHANNEL)).toHaveLength(2);
  });

  it("comes from a list with its stock, and goes back with it", () => {
    const shop = openShop();
    const done = shop.answer<{ batchId: string; inserted: number }>(
      `${CHANNEL}:import-commit`,
      {
        fileName: "malzeme.xlsx",
        rows: [["Vida", "Hammadde", "250"]],
        mapping: { name: 0, type: 1, opening_stock: 2 },
      }
    );
    const [screw] = shop.rows(CHANNEL);
    expect(screw).toMatchObject({ name: "Vida", on_hand: 250 * ONE });
    shop.answer(`${CHANNEL}:import-undo`, done.batchId);
    expect(shop.rows(CHANNEL)).toEqual([]);
  });

  it("refuses a missing product by name", () => {
    const { engine } = openShop();
    expect(() => engine.headOf("yok")).toThrow("Ürün bulunamadı.");
  });
});
