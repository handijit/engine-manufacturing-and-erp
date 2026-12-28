// The screens as somebody who hardly knows computers uses them.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { open, press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";

const type = (field: HTMLElement, value: string): void => {
  fireEvent.change(field, { target: { value } });
  fireEvent.blur(field);
};
const last = async (name: string): Promise<HTMLElement> =>
  (await screen.findAllByRole("dialog", { name })).at(-1) as HTMLElement;

/** A box with a recipe that waits as a draft, open at its recipe. */
const draftRecipe = async () => {
  const shop = openShop();
  const nail = shop.product({ name: "Çivi" });
  shop.product({ name: "Vida" });
  const box = shop.product({ name: "Kasa", type: "finished" });
  const recipe = shop.save("bom.bom", {
    product: box.id,
    valid_from: "2026-12-22",
    output_quantity: ONE,
    components: [{ product: nail.id, quantity: 3 * ONE }],
  });
  show(shop);
  await press("link", "Ürünler ve reçeteler");
  await open("Ürünler", "Kasa");
  await press("tab", "Reçete");
  await press("button", "Bileşen ekle");
  const components = () =>
    shop.get("bom.bom", recipe.id)["components"] as object[];
  const state = () => shop.get("bom.bom", recipe.id)["state"];
  return { components, shop, state };
};
/** Chooses the component of the line that stands open. */
const choose = async (name: RegExp): Promise<void> => {
  const table = await screen.findByRole("table", { name: /^Bileşenler/ });
  const box = within(table).queryByRole("combobox");
  if (box !== null && box.getAttribute("aria-expanded") !== "true")
    fireEvent.click(box);
  fireEvent.click(await screen.findByRole("option", { name }));
  await settled();
};

describe("a line still open in the recipe", () => {
  it("is not dropped by the step: a half one keeps the recipe a draft", async () => {
    const { components, state } = await draftRecipe();
    await choose(/Vida/);
    await press("button", "Reçeteyi yürürlüğe al");
    await screen.findByText(/^Tabloda bitmemiş satır var/);
    expect([state(), components().length]).toEqual(["draft", 1]);
    // Nor by another tab: the line is still there.
    await press("tab", "Operasyonlar");
    await settled();
    screen.getByRole("table", { name: /^Bileşenler/ });
    screen.getByText("Miktarı yazın.");
  });
});

describe("a choice with nothing in it", () => {
  it("lets the customer be written in the order's own form", async () => {
    const shop = openShop();
    shop.product({ name: "Masa", type: "finished" });
    show(shop);
    await press("link", "Siparişler");
    await press("button", "Yeni sipariş");
    await press("button", "Yeni müşteri");
    const card = await last("Yeni müşteri");
    type(within(card).getByRole("textbox", { name: /^Ad/ }), "Yıldız Mobilya");
    fireEvent.click(within(card).getByRole("button", { name: "Kaydet" }));
    await waitFor(() => {
      expect(shop.rows("party.contact")).toMatchObject([
        { name: "Yıldız Mobilya", kind: "customer" },
      ]);
    });
    await screen.findByDisplayValue("Yıldız Mobilya");
    expect(screen.queryByRole("button", { name: "Yeni müşteri" })).toBeNull();
  });
});

describe("a card there already is", () => {
  it.each([
    ["Siparişler", /^Müşteriler/, "Yeni müşteri", "Yıldız Mobilya"],
    ["Ürünler ve reçeteler", /^Tümü/, "Yeni ürün", "Meşe masa"],
  ])("is opened from the name typed on %s", async (page, tab, add, name) => {
    const shop = openShop();
    shop.firm("Yıldız Mobilya");
    shop.product({ name: "Meşe masa", type: "finished" });
    show(shop);
    await press("link", page);
    await press("tab", tab);
    await press("button", add);
    const card = await last(add);
    const field = within(card).getByRole("combobox", { name: /^Ad/ });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: name.slice(0, 3) } });
    fireEvent.click(
      await screen.findByRole("option", { name: new RegExp(name) })
    );
    await screen.findByRole("heading", { name: new RegExp(name) });
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("a question before what is likely a slip", () => {
  it("is asked of goods over the order's plan", async () => {
    const shop = openShop();
    const nail = shop.product({ name: "Çivi" });
    const box = shop.product({ name: "Kasa", type: "finished" });
    shop.stockIn(nail, 1_000);
    shop.recipe({
      product: box.id,
      components: [{ product: nail.id, quantity: ONE }],
    });
    shop.call("workorders.open", { product: box.id, planned_qty: 10 * ONE });
    show(shop);
    await press("link", "Üretim emirleri");
    await press("tab", /^Tümü/);
    const list = await screen.findByRole("table", { name: "Üretim emirleri" });
    fireEvent.click(
      list.querySelector<HTMLElement>("[data-ui-record-link]") as HTMLElement
    );
    await settled();
    const enter = async (): Promise<void> => {
      const form = await last("Mamul gir");
      type(within(form).getByRole("textbox", { name: /Miktar/ }), "100");
      fireEvent.click(within(form).getByRole("button", { name: "Mamulü gir" }));
      await screen.findByText(/^Emir 10 adet için açıldı/);
    };
    await press("button", "Mamul gir");
    await enter();
    fireEvent.click(
      within(await last("Emin misiniz?")).getByRole("button", {
        name: "Vazgeç",
      })
    );
    await settled();
    expect(shop.onHand(box)).toBe(0);
    await enter();
    fireEvent.click(
      within(await last("Emin misiniz?")).getByRole("button", {
        name: "Mamulü gir",
      })
    );
    await waitFor(() => {
      expect(shop.onHand(box)).toBe(100);
    });
  });
});

it("corrects the recipe in force in one form", async () => {
  const shop = openShop();
  const nail = shop.product({ name: "Çivi" });
  const box = shop.product({ name: "Kasa", type: "finished" });
  shop.recipe({
    product: box.id,
    components: [{ product: nail.id, quantity: 3 * ONE }],
  });
  show(shop);
  await press("link", "Ürünler ve reçeteler");
  await open("Ürünler", "Kasa");
  await press("tab", "Reçete");
  await press("button", "Reçeteyi düzelt");
  const form = await last("Kasa reçetesini düzelt");
  type(await within(form).findByDisplayValue("3"), "5");
  fireEvent.click(within(form).getByRole("button", { name: "Kaydet" }));
  await waitFor(() => {
    expect(
      shop.rows("bom.bom", { filters: { state: ["current"] } })
    ).toMatchObject([{ revision: 2 }]);
  });
  expect((await screen.findAllByText("5 adet")).length).toBeGreaterThan(0);
});
