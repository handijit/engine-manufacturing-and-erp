import { describe, expect, it } from "vitest";

import { inOurWords, productRef } from "../../lib/sqlite/recipes";
import { ONE, openShop } from "../support/shop";
import type { Shop } from "../support/shop";

const CHANNEL = "bom.bom";

/** A table of a frame and screws, cut and put together. */
const workshop = () => {
  const shop = openShop();
  const screw = shop.product({
    name: "Vida",
    second_unit: "koli",
    second_factor: 12 * ONE,
  });
  const frame = shop.product({ name: "İskelet", type: "semi" });
  const table = shop.product({ name: "Masa", type: "finished" });
  const cut = shop.station({ name: "Kesim", code: "KES" });
  const paint = shop.station({ name: "Boya", is_outsource: true });
  return { shop, screw, frame, table, cut, paint };
};

const message = (shop: Shop, channel: string, input: object) => {
  const { fields, message: text } = shop.refused(channel, input);
  return [fields.map(({ field }) => field), text] as const;
};

describe("a refusal of the recipe package", () => {
  it("names the record's own fields, and leaves one it does not know", () => {
    const { shop, table } = workshop();
    const refusal = (): unknown => {
      try {
        return inOurWords(() =>
          shop.engine.recipes.explode({
            item: productRef(table.id),
            quantity: 0 as never,
          })
        );
      } catch (error) {
        return error;
      }
    };
    expect(refusal()).toMatchObject({
      code: "INVALID",
      fields: [{ field: "quantity" }],
    });
  });
});

describe("a work centre", () => {
  it("has a code the program gives, and one of its own", () => {
    const shop = openShop();
    expect(shop.station()["code"]).toBe("IST-0001");
    const cut = shop.station({ name: "Kesim", code: "KES" });
    expect(cut).toMatchObject({ daily_minutes: 480, active: true, waiting: 0 });
    expect(
      message(shop, "bom.workcenter:save", { name: "Başka", code: "kes" })[0]
    ).toEqual(["code"]);
    expect(
      shop.save("bom.workcenter", { hourly_rate: 60_000, active: false }, cut)
    ).toMatchObject({ code: "KES", hourly_rate: 60_000, active: false });
    expect(
      shop.rows("bom.workcenter", { filters: { active: true } })
    ).toHaveLength(1);
  });

  it("stays while a recipe runs through it", () => {
    const { cut, paint, screw, shop, table } = workshop();
    shop.recipe({
      product: table.id,
      components: [{ product: screw.id, quantity: ONE }],
      operations: [{ name: "Kesim", workcenter: cut.id }],
    });
    const at = ({ id, version }: typeof cut) => ({ id, version });
    expect(message(shop, "bom.workcenter:remove", at(cut))[1]).toMatch(
      /reçetede/u
    );
    shop.call("bom.workcenter:remove", at(paint));
    expect(shop.rows("bom.workcenter")).toHaveLength(1);
  });
});

describe("a recipe", () => {
  it("keeps its components in the unit they are written in, and its operations in order", () => {
    const { cut, frame, paint, screw, shop, table } = workshop();
    const recipe = shop.recipe({
      product: table.id,
      components: [
        { product: frame.id, quantity: ONE, operation: 1 },
        { product: screw.id, quantity: ONE, unit: "koli", scrap: 500 },
      ],
      operations: [
        {
          name: "Kesim",
          workcenter: cut.id,
          setup_minutes: 15,
          unit_seconds: 90,
        },
        { name: "Boya", workcenter: paint.id },
      ],
    });
    expect(recipe).toMatchObject({
      product_name: "Masa",
      revision: 1,
      state: "current",
      is_used: false,
      component_count: 2,
      operation_count: 2,
      components: [
        { product: frame.id, unit: "adet", scrap: null, operation: 1 },
        { product: screw.id, unit: "koli", scrap: 500, operation: null },
      ],
      operations: [
        { name: "Kesim", setup_minutes: 15, unit_seconds: 90 },
        { name: "Boya", setup_minutes: 0, unit_seconds: 0 },
      ],
    });
    expect(
      shop.read(
        "SELECT is_outsourced FROM manufacturing_operation ORDER BY sort_order"
      )
    ).toEqual([{ is_outsourced: 0 }, { is_outsourced: 1 }]);
    const { nodes, totals } = shop.call<{ nodes: object[]; totals: object[] }>(
      "bom.explode",
      { product: table.id, quantity: 10 * ONE }
    );
    // Ten boxes of twelve and one in twenty lost.
    expect(nodes).toMatchObject([
      { name: "Masa", level: 0 },
      { name: "İskelet", level: 1, quantity: 10 * ONE },
      { name: "Vida", level: 1, quantity: 126 * ONE },
    ]);
    expect(totals).toHaveLength(2);
    expect(
      shop.call("bom.explode", { recipe: recipe.id, quantity: ONE })
    ).toHaveProperty("nodes");
  });

  it("changes by a new revision, which takes over when it is put in force", () => {
    const { frame, screw, shop, table } = workshop();
    const first = shop.recipe({
      product: table.id,
      components: [{ product: screw.id, quantity: 4 * ONE }],
    });
    shop.recipe({
      product: frame.id,
      components: [{ product: screw.id, quantity: ONE }],
    });
    const { id } = shop.call<{ id: string }>("bom.bom.newRevision", {
      id: first.id,
    });
    const draft = shop.get(CHANNEL, id);
    expect(draft).toMatchObject({ revision: 2, state: "draft" });
    const saved = shop.save(
      CHANNEL,
      { components: [{ product: screw.id, quantity: 6 * ONE }] },
      draft
    );
    expect(
      shop.call("bom.bom.activate", { id, version: saved.version })
    ).toEqual({ state: "current" });
    const list = (query: object = {}) =>
      shop
        .rows(CHANNEL, query)
        .map((row) => [row["product_name"], row["revision"], row["state"]]);
    expect(list()).toEqual([
      ["İskelet", 1, "current"],
      ["Masa", 2, "current"],
      ["Masa", 1, "old"],
    ]);
    const sort = { field: "product_name", direction: "desc" };
    expect(list({ sort })[0]).toEqual(["Masa", 2, "current"]);
    expect(list({ filters: { state: ["old"] } })).toHaveLength(1);
    expect(list({ filters: { product: [frame.id] } })).toHaveLength(1);
    expect(list({ search: "iske" })).toHaveLength(1);
  });

  it("says in the form's own words what is wrong with it", () => {
    const { frame, screw, shop, table } = workshop();
    const base = { product: table.id, valid_from: "2026-12-22" };
    const save = (components: object[]) =>
      message(shop, `${CHANNEL}:save`, { ...base, components });
    expect(save([])[0]).toEqual(["components"]);
    expect(save([{ product: screw.id, quantity: ONE, unit: "kg" }])).toEqual([
      ["components"],
      "Vida kg ile ölçülmüyor. adet yazın ya da ürün kartına ikinci birimi ekleyin.",
    ]);
    expect(save([{ product: table.id, quantity: ONE }])[0]).toEqual([
      "components",
    ]);
    shop.recipe({
      ...base,
      components: [{ product: frame.id, quantity: ONE }],
    });
    const round = shop.save(CHANNEL, {
      ...base,
      product: frame.id,
      components: [{ product: table.id, quantity: ONE }],
    });
    // A table of a frame of a table.
    expect(
      shop.refused("bom.bom.activate", {
        id: round.id,
        version: round.version,
      }).code
    ).toBe("INVALID");
    expect(shop.refused("bom.bom.newRevision", { id: "yok" }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("is removed and brought back", () => {
    const { screw, shop, table } = workshop();
    const { id, version } = shop.recipe({
      product: table.id,
      components: [{ product: screw.id, quantity: ONE }],
    });
    shop.call(`${CHANNEL}:remove`, { id, version });
    expect(shop.rows(CHANNEL)).toEqual([]);
    expect(shop.refusal(`${CHANNEL}:get`, id)).toBe("NOT_FOUND");
    const removed = shop.read<{ version: number }>(
      "SELECT version FROM manufacturing_recipe WHERE id = ?",
      id
    )[0]!;
    shop.call(`${CHANNEL}:restore`, { id, version: removed.version });
    expect(shop.rows(CHANNEL)).toHaveLength(1);
  });
});
