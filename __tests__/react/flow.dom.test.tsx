// The short ways of the workshop's three jobs: an order opened and started at once, its goods entered
// until it closes, a receipt and a shipment on one screen each.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";

/** Picks a record in a field that is searched. */
const pick = async (field: RegExp, name: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("combobox", { name: field }));
  fireEvent.click(await screen.findByRole("option", { name }));
  await settled();
};
const type = (field: HTMLElement, value: string): void => {
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};

/** Whether the closed part of a form stands open. */
const isMoreOpen = (form: HTMLElement): boolean =>
  within(form)
    .getByText("Diğer bilgiler")
    .closest("[aria-expanded]")
    ?.getAttribute("aria-expanded") === "true" ||
  within(form).getByText("Diğer bilgiler").closest("details")?.open === true;

describe("a work order", () => {
  it("is opened and started in one form, and closes when its plan is made", async () => {
    const shop = openShop();
    const nail = shop.product({ name: "Çivi" });
    const box = shop.product({ name: "Kasa", type: "finished" });
    shop.stockIn(nail, 5);
    shop.recipe({
      product: box.id,
      components: [{ product: nail.id, quantity: 3 * ONE }],
    });
    show(shop);
    await press("link", "Üretim emirleri");
    await press("button", "Yeni üretim emri");
    const form = await screen.findByRole("dialog");
    expect(isMoreOpen(form)).toBe(false);
    await pick(/Ürün/, /Kasa/);
    type(within(form).getByRole("textbox", { name: /Miktar/ }), "2");
    fireEvent.click(within(form).getByRole("switch", { name: /Föyü/ }));
    await press("button", "Emri aç ve başlat");
    const page = await screen.findByTestId("work-order");
    expect(shop.rows("workorders.order")[0]).toMatchObject({
      status: "released",
      planned_qty: 2 * ONE,
    });
    expect(document.body.textContent).toContain("Eksik malzeme: Çivi 1 adet.");

    fireEvent.click(within(page).getByRole("button", { name: "Mamul gir" }));
    await press("button", "Mamulü gir");
    await waitFor(() =>
      expect(shop.rows("workorders.order")[0]).toMatchObject({
        status: "closed",
      })
    );
    expect(shop.onHand(nail)).toBe(-1);
    expect(document.body.textContent).toContain("Planlanan miktar doldu");
  });
});

describe("a paper of goods", () => {
  it("is a receipt on one screen, today's date in it", async () => {
    const shop = openShop();
    shop.product({ name: "Vida" });
    shop.firm("Hırdavat Dünyası", "supplier");
    show(shop);
    await press("link", "Stok");
    await press("button", "Mal kabul");
    const page = await screen.findByTestId("new-receipt");
    expect(within(page).queryByRole("button", { name: "İleri" })).toBeNull();
    expect(within(page).getByLabelText(/^Tarih/)).toHaveProperty(
      "value",
      expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
    );
    await press("button", "Kabul et");
    expect(document.body.textContent).toContain("İşaretli alanları düzeltin.");
  });

  it("is a shipment on one screen: the order's customer and lots stand ready", async () => {
    const shop = openShop();
    const table = shop.product({ name: "Masa", type: "finished" });
    shop.stockIn(table, 4);
    const order = shop.save("orders.order", {
      contact: shop.firm("Yıldız Mobilya").id,
      date: "2026-12-22",
      due_on: "2026-12-30",
      lines: [{ product: table.id, quantity: 3 * ONE }],
    });
    shop.call("orders.order.confirm", { order: order.id });
    show(shop);
    await press("link", "Siparişler");
    await press("tab", /^Tümü/);
    const list = await screen.findByRole("table", { name: "Siparişler" });
    fireEvent.click(
      list.querySelector<HTMLElement>("[data-ui-record-link]") as HTMLElement
    );
    await settled();
    await press("button", "Sevk et");
    const page = await screen.findByTestId("new-shipment");
    await within(page).findByDisplayValue("3");
    expect(isMoreOpen(page)).toBe(false);
    await press("button", "Sevk et");
    await screen.findByTestId("shipment");
    expect(shop.onHand(table)).toBe(1);
  });
});
