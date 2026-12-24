// Lists longer than one page, in the engine's own screens over its own file: how many there are is
// said, and the rest is reached.
import { waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { open, press, rowsIn, show } from "../support/program";
import { ONE, openShop } from "../support/shop";
import { multiply } from "../support/volume";

const TODAY = "2026-12-22";
const world = () => {
  const shop = openShop();
  const table = shop.product({
    type: "finished",
    name: "Masa",
    lot_tracked: true,
    expiry_kind: "none",
  });
  const customer = shop.firm("Yıldız Mobilya");
  const order = () =>
    shop.save("orders.order", {
      contact: customer.id,
      date: TODAY,
      due_on: TODAY,
      lines: [{ product: table.id, quantity: ONE }],
    });
  return { order, shop, table };
};

describe("a list longer than one page", () => {
  it("opens every order with the latest one first, and says how many there are", async () => {
    const { order, shop } = world();
    multiply(shop.directory, 130, order);
    show(shop);
    await press("link", "Siparişler");
    await press("tab", /^Tümü/);
    const rows = await rowsIn("Siparişler");
    expect(rows).toHaveLength(100);
    expect(rows[0]?.textContent).toContain("22.12.2026");
    expect(document.body.textContent).toContain("131 kayıttan ilk 100 tanesi");
  });

  it("reaches the first fault of a machine", async () => {
    const { shop } = world();
    const { id: equipment } = shop.save("equipment.equipment", {
      name: "Testere",
      workcenter: shop.station().id,
    });
    multiply(shop.directory, 130, () =>
      shop.save("equipment.breakdown", {
        equipment,
        description: "Motor ısınıyor",
        reported_at: "2026-12-22T08:00:00.000Z",
      })
    );
    show(shop);
    await press("link", "Bakım");
    await press("tab", /^Makineler/);
    await open("Makineler ve kalıplar", "Testere");
    await press("tab", /^Arızalar/);
    expect(await rowsIn("Arızalar")).toHaveLength(100);
    expect(document.body.textContent).toContain("131 kayıttan ilk 100 tanesi");
    await press("button", "Daha fazla göster");
    await waitFor(async () =>
      expect(await rowsIn("Arızalar")).toHaveLength(131)
    );
    expect(document.body.textContent).not.toContain("kayıttan ilk");
  });

  it("offers every closed box and every lot to a shipment", async () => {
    const { order, shop, table } = world();
    let made = 0;
    const lotOf = (name: string): string =>
      shop.stockIn(table, 1, { lot: `${name}${String(++made)}` }) as string;
    const box = (): void => {
      const lot = shop.get("stock.lot", lotOf("K"));
      const { id } = shop.save("trace.package", {});
      shop.call("trace.package.scanIn", {
        package: id,
        quantity: ONE,
        code: lot["lot_no"],
      });
      shop.call("trace.package.close", { package: id });
    };
    // The first one opens the rows the others only add to.
    box();
    multiply(shop.directory, 230, box);
    multiply(shop.directory, 1_010, () => lotOf("S"));
    const { id } = order();
    shop.call("orders.order.confirm", { order: id });
    show(shop);
    await press("link", "Siparişler");
    await press("tab", /^Sevke hazır/);
    await open("Siparişler", "Yıldız Mobilya");
    await press("button", /Sevk et/);
    expect(await rowsIn("Sevke hazır koliler")).toHaveLength(232);
    expect((await rowsIn("Ürünler")).length).toBeGreaterThan(1_010);
  });
});
