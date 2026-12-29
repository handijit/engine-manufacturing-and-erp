// Every screen stays open in its tab, over a bar whose figures are the lists they open.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, show } from "../support/program";
import { ONE, openShop } from "../support/shop";

const strip = (): HTMLElement =>
  screen.getByRole("navigation", { name: "Açık sekmeler" });
const openTab = (name: string | RegExp): void => {
  fireEvent.click(within(strip()).getByRole("button", { name }));
};
const bar = (): HTMLElement =>
  screen.getByRole("contentinfo", { name: "Durum çubuğu" });
/** The screen of the tab on view; the others stay in the document as they were left. */
const pane = (): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>(".hd-app-shell__content")].find(
    ({ style }) => style.display !== "none"
  ) as HTMLElement;

it("opens the orders a figure of the bar counts", async () => {
  const shop = openShop();
  const nail = shop.product({ name: "Çivi" });
  const box = shop.product({ name: "Kasa", type: "finished" });
  shop.recipe({
    product: box.id,
    components: [{ product: nail.id, quantity: 3 * ONE }],
  });
  show(shop);
  await press("link", "Raporlar");
  for (const label of ["Açık emir", "Geciken", "Eksik malzeme"]) {
    const figure = await within(bar()).findByRole("button", {
      name: new RegExp(`^${label}`),
    });
    fireEvent.click(figure);
    await screen.findByRole("heading", { name: "Üretim emirleri" });
    const chosen = await screen.findByRole("tab", {
      name: /^Tümü/,
      selected: true,
    });
    await waitFor(() => {
      const said = figure.querySelector("strong")?.textContent;
      expect(said).toMatch(/^\d+$/);
      expect(chosen.textContent).toContain(said);
    });
  }
  expect(
    within(strip()).getAllByRole("button", { name: "Üretim emirleri" })
  ).toHaveLength(1);
});

it("keeps what was searched while another tab is looked at", async () => {
  show(openShop());
  await press("link", "Ürünler ve reçeteler");
  const search = (): HTMLInputElement =>
    within(pane()).getByRole<HTMLInputElement>("searchbox");
  fireEvent.change(search(), { target: { value: "kasa" } });
  await press("link", "Siparişler");
  openTab("Ürünler ve reçeteler");
  await screen.findByRole("heading", { name: "Ürünler ve reçeteler" });
  expect(search().value).toBe("kasa");
});

it("closes the window of a new product, and goes back to the list from one deleted", async () => {
  const shop = openShop();
  show(shop);
  await press("link", "Ürünler ve reçeteler");
  await press("button", "Yeni ürün");
  const form = within(await screen.findByRole("dialog"));
  fireEvent.change(form.getByLabelText(/^Ad/), { target: { value: "Kasa" } });
  fireEvent.click(form.getByRole("button", { name: /kaydet|ekle|aç/i }));
  await screen.findByRole("heading", { name: /Kasa/ });
  openTab("Ürünler ve reçeteler");
  await screen.findByRole("heading", { name: "Ürünler ve reçeteler" });
  expect(screen.queryByRole("dialog")).toBeNull();
  openTab(/· Kasa$/);
  await screen.findByRole("heading", { name: /Kasa/ });
  await press("button", "Diğer işlemler");
  fireEvent.click(await screen.findByRole("menuitem", { name: /sil$/i }));
  await screen.findByRole("heading", { name: "Ürünler ve reçeteler" });
  expect(within(strip()).queryByRole("button", { name: /· Kasa$/ })).toBeNull();
  // Its tab is closed: "Geri al" opens the page again, from whatever screen is on view.
  fireEvent.click(screen.getByRole("link", { name: "Raporlar" }));
  await screen.findByRole("heading", { name: "Raporlar" });
  fireEvent.click(await screen.findByRole("button", { name: "Geri al" }));
  await screen.findByRole("heading", { name: /Kasa/ });
});

it("opens the receipt of goods every time F3 is pressed", async () => {
  show(openShop());
  await screen.findByRole("heading", { name: "Bugün" });
  for (let time = 0; time < 2; time += 1) {
    fireEvent.keyDown(window, { key: "F3", code: "F3" });
    await screen.findByTestId("new-receipt");
    expect(pane().querySelector('[data-testid="new-receipt"]')).not.toBeNull();
    await press("link", "Stok");
    await waitFor(() => {
      expect(pane().querySelector('[data-testid="new-receipt"]')).toBeNull();
    });
  }
});
