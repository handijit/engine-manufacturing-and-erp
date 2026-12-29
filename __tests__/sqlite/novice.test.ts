// What somebody who hardly knows computers gets wrong first, and how it is put right.
import { describe, expect, it } from "vitest";

import { ONE, openShop, tableShop } from "../support/shop";

const boxShop = () => {
  const shop = openShop();
  const nail = shop.product({ name: "Çivi" });
  const box = shop.product({ name: "Kasa", type: "finished" });
  shop.stockIn(nail, 100);
  const recipe = shop.recipe({
    product: box.id,
    components: [{ product: nail.id, quantity: 3 * ONE }],
  });
  return { shop, nail, box, recipe };
};

describe("goods and the materials they took", () => {
  it("are taken back together, whichever is pressed", () => {
    const { box, nail, shop } = boxShop();
    const { id } = shop.call<{ id: string }>("workorders.open", {
      product: box.id,
      planned_qty: 10 * ONE,
    });
    const postings = () =>
      shop.call<{
        postings: { id: string; isOfEntry: boolean; isReversed: boolean }[];
      }>("workorders.detail", { order: id }).postings;
    const enter = () =>
      shop.call("workorders.receiveOutput", { order: id, quantity: 4 * ONE });
    enter();
    expect([shop.onHand(box), shop.onHand(nail)]).toEqual([4, 88]);
    const issue = postings().find(({ isOfEntry }) => isOfEntry);
    shop.call("workorders.posting.reverse", {
      posting: issue?.id,
      reason: "Yanlış",
    });
    expect([shop.onHand(box), shop.onHand(nail)]).toEqual([0, 100]);
    expect(postings().map(({ isReversed }) => isReversed)).toEqual([
      true,
      true,
    ]);
    expect(
      shop.refusal("workorders.posting.reverse", {
        posting: issue?.id,
        reason: "Yanlış",
      })
    ).toBe("WRONG_STATUS");
    enter();
    expect([shop.onHand(box), shop.onHand(nail)]).toEqual([4, 88]);
  });

  it("say once what a paper of several lines took below zero", () => {
    const { nail, shop } = boxShop();
    const { warnings } = shop.call<{ warnings: string[] }>(
      "orders.shipment.post",
      {
        contact: shop.firm("Yıldız").id,
        date: "2026-12-22",
        lines: [
          { product: nail.id, quantity: 95 * ONE },
          { product: nail.id, quantity: 8 * ONE },
        ],
      }
    );
    expect(warnings).toEqual([
      "Çivi: kayıtta 100 adet vardı, 103 adet çıktı; stok 3 adet eksiye düştü.",
    ]);
  });
});

describe("a recipe in force", () => {
  it("is corrected in one step, the old one kept and an open order left alone", () => {
    const { box, nail, recipe, shop } = boxShop();
    const { id: order } = shop.call<{ id: string }>("workorders.open", {
      product: box.id,
      planned_qty: ONE,
    });
    const { id } = shop.call<{ id: string }>("bom.bom.correct", {
      id: recipe.id,
      output_quantity: ONE,
      components: [{ product: nail.id, quantity: 5 * ONE }],
    });
    expect(shop.get("bom.bom", id)).toMatchObject({
      state: "current",
      revision: 2,
      components: [{ product: nail.id, quantity: 5 * ONE }],
    });
    expect(shop.get("bom.bom", recipe.id)["state"]).toBe("old");
    expect(
      shop.call<{ materials: object[] }>("workorders.detail", { order })
        .materials
    ).toMatchObject([{ required: 3 * ONE }]);
    // The same day once more.
    shop.call("bom.bom.correct", {
      id,
      output_quantity: ONE,
      components: [{ product: nail.id, quantity: 6 * ONE }],
      operations: [{ name: "Çakma", workcenter: shop.station().id }],
    });
    expect(shop.rows("bom.bom", { filters: { state: ["current"] } })).toEqual([
      expect.objectContaining({ revision: 3, operation_count: 1 }),
    ]);
  });

  it("stays as it was when the correction is refused", () => {
    const { box, recipe, shop } = boxShop();
    // A product cannot be made of itself.
    shop.refused("bom.bom.correct", {
      id: recipe.id,
      output_quantity: ONE,
      components: [{ product: box.id, quantity: ONE }],
    });
    expect(shop.rows("bom.bom")).toEqual([
      expect.objectContaining({ id: recipe.id, state: "current" }),
    ]);
  });
});

describe("what came out of an operation", () => {
  it("is written in one go: sound, spoilt and over", () => {
    const { detail, event, order, reason, shop } = tableShop();
    const { id } = order(10);
    shop.call("workorders.release", { order: id });
    event(id, 1, "start");
    const operation = detail(id).operations[0]?.id;
    const record = "shopfloor.record";
    expect(shop.refused(record, { operation }).message).toBe(
      "Sağlam ya da fire miktarını yazın."
    );
    // Without the reason of the spoilt none of it is written.
    expect(
      shop.refused(record, { operation, good: 7 * ONE, scrap: 3 * ONE }).message
    ).toBe("Fire nedenini seçin.");
    expect(detail(id).operations[0]).toMatchObject({ good: 0, scrap: 0 });
    shop.call(record, {
      operation,
      good: 7 * ONE,
      scrap: 3 * ONE,
      reason: reason("scrap", "Çatlak").id,
      isFinished: true,
    });
    expect(detail(id).operations[0]).toMatchObject({
      good: 7 * ONE,
      scrap: 3 * ONE,
      status: "done",
    });
  });

  it("takes only the sound or only the spoilt, and goes on", () => {
    const { detail, event, order, reason, shop } = tableShop();
    const { id } = order(10);
    shop.call("workorders.release", { order: id });
    event(id, 1, "start");
    const operation = detail(id).operations[0]?.id;
    shop.call("shopfloor.record", { operation, good: 4 * ONE });
    shop.call("shopfloor.record", {
      operation,
      scrap: ONE,
      reason: reason("scrap", "Çatlak").id,
    });
    const [now] = detail(id).operations;
    expect(now).toMatchObject({ good: 4 * ONE, scrap: ONE });
    expect(now?.status).not.toBe("done");
  });
});
