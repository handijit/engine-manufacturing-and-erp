import { describe, expect, it } from "vitest";

import { tableShop } from "../support/shop";

/** What a cancelled paper or an entry taken back is asked with. */
const ASKED = {
  "equipment.maintenance.cancel": { completion: "yok" },
  "orders.order.cancel": { order: "yok" },
  "orders.shipment.cancel": { shipment: "yok" },
  "purchasing.order.cancel": { order: "yok" },
  "shopfloor.event.reverse": { event: "yok" },
  "stock.receipt.cancel": { id: "yok" },
  "stock.return.cancel": { id: "yok" },
  "workorders.cancel": { order: "yok" },
  "workorders.posting.reverse": { posting: "yok" },
};

describe("a reason that was not told", () => {
  it.each(Object.entries(ASKED))("does not stop %s", (channel, input) => {
    const { shop } = tableShop();
    // The paper is looked for: the empty reason was taken.
    expect(shop.refused(channel, { ...input, reason: " " }).code).toBe(
      "NOT_FOUND"
    );
  });

  it("is still asked for where the reason is the record itself", () => {
    const { shop } = tableShop();
    for (const [channel, input] of [
      ["trace.recall.open", { lot: "yok" }],
      ["quality.nonconformity.withdraw", { nonconformity: "yok" }],
      ["orders.order.close", { order: "yok" }],
    ] as const)
      expect(
        shop.refused(channel, { ...input, reason: "" }).fields
      ).toMatchObject([{ field: "reason", message: "Nedenini yazın." }]);
  });
});
