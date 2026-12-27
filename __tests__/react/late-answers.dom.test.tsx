// Another warehouse is chosen and its sheet comes late: nothing is counted on the one before it.
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it, vi } from "vitest";

import { press, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";
import type { Shop } from "../support/shop";

/** The channel answers from now on when the test says so. */
const hold = (shop: Shop, slow: string) => {
  const own = shop.answer.bind(shop);
  const waiting: (() => void)[] = [];
  vi.spyOn(shop, "answer").mockImplementation(((
    channel: string,
    input: unknown
  ) => {
    const given = own(channel, input);
    return channel === slow
      ? new Promise((resolve) => {
          waiting.push(() => resolve(given));
        })
      : given;
  }) as never);
  return {
    waiting,
    answer: () =>
      act(async () => {
        for (const go of waiting.splice(0)) go();
        await new Promise((resolve) => setTimeout(resolve, 0));
      }),
  };
};
const pick = async (field: RegExp, name: RegExp): Promise<void> => {
  fireEvent.click(await screen.findByRole("combobox", { name: field }));
  fireEvent.click(await screen.findByRole("option", { name }));
  await settled();
};

it("counts a warehouse on its own sheet", async () => {
  const shop = openShop();
  const back = shop.save("stock.warehouse", { code: "D2", name: "Arka depo" });
  const front = shop.save("stock.warehouse", { code: "D3", name: "Ön depo" });
  for (const [name, { id }] of [
    ["Çivi", back],
    ["Vida", front],
  ] as const)
    shop.product({ name, warehouse: id, opening_stock: 5 * ONE });
  show(shop);
  await press("link", "Stok");
  await press("tab", "Sayım");
  await pick(/Sayılan depo/, /Arka depo/);
  await screen.findByLabelText(/^Sayılan .*Çivi/);
  const held = hold(shop, "stock.count.sheet");
  await pick(/Sayılan depo/, /Ön depo/);
  await waitFor(() => {
    expect(held.waiting).toHaveLength(1);
  });
  expect(screen.queryByLabelText(/^Sayılan .*Çivi/)).toBeNull();
  await held.answer();
  const table = await screen.findByRole("table", { name: "Sayım listesi" });
  within(table).getByLabelText(/^Sayılan .*Vida/);
});
