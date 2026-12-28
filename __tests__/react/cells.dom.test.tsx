// TASARIM §6 "Hücre yerinde düzenlenir": every table of the program says how each column is edited
// or why it is not, and the lines of a record open to change are typed in their own table.
import { undeclaredCells } from "@handijitcom/qa";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { WORKSHOP_SAMPLE } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { linksIn, press, rowsIn, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";

const PAGES = [
  "Siparişler",
  "Üretim emirleri",
  "Atölye",
  "Stok",
  "Kalite",
  "Bakım",
  "Satın alma",
  "Ürünler ve reçeteler",
  "Personel",
];
const tabNames = (): string[] =>
  screen.queryAllByRole("tab").map(({ textContent }) => textContent ?? "");
/** Each tab of the page on view, and what its tables leave unsaid. */
const readTabs = async (
  where: string,
  found: Set<string>,
  each: (tab: string) => Promise<void> = async () => undefined
): Promise<void> => {
  const names = tabNames();
  for (const name of names.length === 0 ? [""] : names) {
    if (name !== "") {
      const tab = screen
        .getAllByRole("tab")
        .find(({ textContent }) => textContent === name);
      fireEvent.click(tab as HTMLElement);
      await settled();
      await settled();
    }
    for (const column of undeclaredCells()) found.add(`${where}: ${column}`);
    await each(name);
  }
};

describe("the cells of the tables", () => {
  it("say on every screen how they are edited, or why they are not", async () => {
    const shop = openShop({ sector: { sample: WORKSHOP_SAMPLE } } as never);
    shop.call("sample.load");
    show(shop);
    const found = new Set<string>();
    const read = new Set<string>();
    for (const page of PAGES) {
      await press("link", page);
      await readTabs(page, found, async (tab) => {
        const [table] = screen.queryAllByRole("table");
        const [name] = table === undefined ? [] : linksIn(table);
        if (name === undefined) return;
        read.add(page);
        fireEvent.click(name);
        await settled();
        await settled();
        await readTabs(`${page} › ${tab} › kayıt`, found);
        await press("link", page);
        const again = screen
          .queryAllByRole("tab")
          .find(({ textContent }) => textContent === tab);
        if (again !== undefined) fireEvent.click(again);
        await settled();
      });
    }
    expect([...found]).toEqual([]);
    expect(read.size).toBeGreaterThan(5);
  }, 120_000);
});

const draftOrder = (): { shop: Shop; order: Row } => {
  const shop = openShop();
  const table = shop.product({ type: "finished", name: "Masa" });
  shop.product({ type: "finished", name: "Sandalye" });
  const order = shop.save("orders.order", {
    contact: shop.firm("Yıldız Mobilya").id,
    date: "2026-12-22",
    due_on: "2026-12-30",
    lines: [{ product: table.id, quantity: 2 * ONE, unit_price: 1_000_000 }],
  });
  return { shop, order };
};
const linesOf = (shop: Shop, { id }: Row): readonly Row[] =>
  shop.get("orders.order", id)["lines"] as readonly Row[];
const openLines = async (shop: Shop): Promise<void> => {
  show(shop);
  await press("link", "Siparişler");
  await press("tab", /^Tümü/);
  const [row] = await rowsIn("Siparişler");
  fireEvent.click(linksIn(row as HTMLElement)[0]!);
  await settled();
  await press("tab", /^Satırlar/);
};

describe("the lines of a draft order", () => {
  it("are changed in their cells, added and taken away in the table", async () => {
    const { order, shop } = draftOrder();
    await openLines(shop);
    const [line] = await rowsIn("Satırlar");
    fireEvent.click(
      within(line as HTMLElement).getByRole("button", { name: /Miktar/ })
    );
    const box = await within(line as HTMLElement).findByRole("textbox");
    fireEvent.change(box, { target: { value: "5" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() =>
      expect(linesOf(shop, order)[0]).toMatchObject({ quantity: 5 * ONE })
    );

    await press("button", "Ürün ekle");
    fireEvent.click(await screen.findByRole("option", { name: "Sandalye" }));
    expect(linesOf(shop, order)).toHaveLength(1);
  });

  it("take a discount of the whole in the list and on the order's page", async () => {
    const { order, shop } = draftOrder();
    const saved = (): Row => shop.get("orders.order", order.id);
    show(shop);
    await press("link", "Siparişler");
    await press("tab", /^Tümü/);
    const [row] = await rowsIn("Siparişler");
    fireEvent.click(
      within(row as HTMLElement).getByRole("button", { name: /İskonto/ })
    );
    const cell = await within(row as HTMLElement).findByRole("textbox");
    fireEvent.change(cell, { target: { value: "%10" } });
    fireEvent.keyDown(cell, { key: "Enter" });
    await waitFor(() => expect(saved()["discount_rate"]).toBe(1_000));

    const [again] = await rowsIn("Siparişler");
    fireEvent.click(linksIn(again as HTMLElement)[0]!);
    await settled();
    await press("tab", /^Satırlar/);
    const box = await screen.findByRole<HTMLInputElement>("textbox", {
      name: /İskonto/,
    });
    expect(box.value).toBe("%10");
    // What cannot be read, or is over the order, writes nothing and says why.
    fireEvent.change(box, { target: { value: "on" } });
    fireEvent.blur(box);
    await settled();
    expect(saved()["discount_rate"]).toBe(1_000);
    fireEvent.change(box, { target: { value: "99999999" } });
    fireEvent.blur(box);
    expect(await screen.findByText(/aşamaz/)).toBeTruthy();
    fireEvent.change(box, { target: { value: "50" } });
    fireEvent.blur(box);
    await waitFor(() =>
      expect(saved()).toMatchObject({ discount: 5_000, discount_rate: null })
    );
  });

  it("stay on the tab they are on when the page is come back to", async () => {
    const { shop } = draftOrder();
    await openLines(shop);
    await press("link", "Stok");
    await press("button", /^Geri/);
    expect(
      screen.getByRole("tab", { name: /^Satırlar/ }).ariaSelected ??
        screen
          .getByRole("tab", { name: /^Satırlar/ })
          .getAttribute("aria-selected")
    ).toBe("true");
  });

  /** The order's page, its next save answered with a refusal, or the order saved elsewhere. */
  const refusing = async (how: "refused" | "moved"): Promise<void> => {
    const { order, shop } = draftOrder();
    const answers = {
      ...shop,
      answer: (channel: string, input?: unknown) =>
        channel === "orders.order:save"
          ? { ok: false, code: "INVALID", message: WHY, fields: [] }
          : shop.answer(channel, input),
    } as Shop;
    await openLines(how === "refused" ? answers : shop);
    if (how === "moved")
      shop.save(
        "orders.order",
        { note: "Acele" },
        shop.get("orders.order", order.id)
      );
  };
  const WHY = "Bu siparişin satırı değişmez.";
  const MOVED = "Satırlar bu arada değişti. Yeniden deneyin.";

  it.each([
    ["refused", WHY],
    ["moved", MOVED],
  ] as const)("say why a line is not taken away: %s", async (how, why) => {
    await refusing(how);
    await press("button", "Çıkar: 1. satır");
    expect(await screen.findByText(why)).toBeTruthy();
  });

  it.each([
    ["refused", WHY],
    ["moved", MOVED],
  ] as const)("say why a line is not added: %s", async (how, why) => {
    await refusing(how);
    await press("button", "Ürün ekle");
    fireEvent.click(await screen.findByRole("option", { name: "Sandalye" }));
    await settled();
    const box = await screen.findByRole("textbox", { name: "Miktar" });
    fireEvent.change(box, { target: { value: "3" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await settled();
    // The row is written when it is left.
    act(() => screen.getByRole("button", { name: "Ürün ekle" }).focus());
    expect(await screen.findByText(why)).toBeTruthy();
  });

  it.each([
    ["refused", WHY],
    ["moved", MOVED],
  ] as const)("say why a cell is not changed: %s", async (how, why) => {
    await refusing(how);
    const [line] = await rowsIn("Satırlar");
    fireEvent.click(
      within(line as HTMLElement).getByRole("button", { name: /Miktar/ })
    );
    const box = await within(line as HTMLElement).findByRole("textbox");
    fireEvent.change(box, { target: { value: "5" } });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(await screen.findByText(new RegExp(why))).toBeTruthy();
  });

  it("are read once the order is approved", async () => {
    const { order, shop } = draftOrder();
    shop.call("orders.order.confirm", { order: order.id });
    await openLines(shop);
    const [line] = await rowsIn("Satırlar");
    expect(line?.textContent).toContain("Masa");
    expect(screen.queryByRole("button", { name: "Ürün ekle" })).toBeNull();
  });
});
