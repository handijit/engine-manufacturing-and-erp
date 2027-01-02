// Every screen stays open in its tab, over a bar whose figures are the lists they open.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it } from "vitest";

import { press, show } from "../support/program";
import { ONE, openShop, tableShop } from "../support/shop";

const strip = (): HTMLElement =>
  screen.getByRole("navigation", { name: "Açık sekmeler" });
const openTab = (name: string | RegExp): void => {
  fireEvent.click(within(strip()).getByRole("button", { name }));
};
const bar = (): HTMLElement =>
  screen.getByRole("region", { name: "Durum çubuğu" });
/** The screen of the tab on view; the others stay in the document as they were left. */
const pane = (): HTMLElement =>
  [...document.querySelectorAll<HTMLElement>(".hd-app-shell__content")].find(
    ({ style }) => style.display !== "none"
  ) as HTMLElement;

it("opens the orders a figure of the bar counts", async () => {
  const { order, shop } = tableShop();
  const late = order(10, { due_on: "2026-12-20" });
  order(5, { due_on: "2026-12-24" });
  order(5, { due_on: "2027-02-01" });
  shop.call("workorders.release", { order: late.id, reason: "Yolda" });
  show(shop);
  await press("link", "Raporlar");
  for (const [label, count] of [
    ["Açık emir", "1"],
    ["Geciken", "1"],
    ["Eksik malzeme", "3"],
  ] as const) {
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
      expect(figure.querySelector("strong")?.textContent).toBe(count);
      // The tab counts what is under it, not every order there is.
      expect(chosen.textContent).toMatch(new RegExp(`^Tümü\\D*${count}$`));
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

it("keeps the count of a tab when another is chosen, and says a filter once", async () => {
  const shop = openShop();
  shop.product({ name: "Çivi" });
  show(shop);
  await press("link", "Stok");
  const stock = (): HTMLElement =>
    within(pane()).getByRole("tab", { name: /^Stok/ });
  await waitFor(() => {
    expect(stock().textContent).toMatch(/^Stok\D*1$/);
  });
  within(pane()).getByText("Etkin");
  expect(
    within(pane()).queryByRole("button", { name: "Süzgeci temizle" })
  ).toBeNull();
  await press("tab", /^Hareketler/);
  expect(stock().textContent).toMatch(/^Stok\D*1$/);
  expect(
    within(pane()).getByRole("tab", { name: /^Hareketler/ }).textContent
  ).toBe("Hareketler");
});

it("names who reported a fault", async () => {
  const shop = openShop();
  const who = shop.save("staff.employee", { name: "Cem Uçar" });
  const saw = shop.save("equipment.equipment", {
    name: "Testere",
    workcenter: shop.station().id,
  });
  shop.save("equipment.breakdown", {
    equipment: saw.id,
    description: "Durdu",
    reported_by: who.id,
  });
  show(shop);
  await press("link", "Bakım");
  await press("tab", /^Arızalar/);
  const list = await screen.findByRole("table", { name: "Arızalar" });
  within(list).getByText("Cem Uçar");
  expect(list.textContent).not.toContain(who.id);
});

it("opens a corrective action from the subject its row begins with", async () => {
  const shop = openShop();
  const fault = shop.save("quality.nonconformity", {
    origin: "final",
    product: shop.product({ name: "Çivi" }).id,
    quantity: ONE,
    description: "Paslı",
  });
  shop.save("quality.action", {
    subject: "Depo nemli",
    nonconformity: fault.id,
    owner: shop.save("staff.employee", { name: "Elif Su" }).id,
    due_on: "2026-12-30",
  });
  show(shop);
  await press("link", "Kalite");
  await press("tab", /^Düzeltici faaliyetler/);
  const list = await screen.findByRole("table", {
    name: "Düzeltici faaliyetler",
  });
  const [first] = list.querySelectorAll<HTMLElement>("[data-ui-record-link]");
  expect(first?.textContent).toBe("Depo nemli");
  fireEvent.click(first as HTMLElement);
  await screen.findByTestId("action");
});
