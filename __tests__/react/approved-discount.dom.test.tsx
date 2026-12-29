// A file of its own: notices outlive a test, and the one of another discount says the same words.
import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";

import { linksIn, press, rowsIn, settled, show } from "../support/program";
import { ONE, openShop } from "../support/shop";

it("takes the discount of an approved order on its page, and takes it back", async () => {
  const shop = openShop();
  const table = shop.product({ name: "Masa", type: "finished" });
  const order = shop.save("orders.order", {
    contact: shop.firm("Yıldız Mobilya").id,
    date: "2026-12-22",
    due_on: "2026-12-30",
    lines: [{ product: table.id, quantity: ONE, unit_price: 500 * ONE }],
  });
  shop.call("orders.order.confirm", { order: order.id });
  show(shop);
  await press("link", "Siparişler");
  await press("tab", /^Tümü/);
  const [row] = await rowsIn("Siparişler");
  fireEvent.click(linksIn(row as HTMLElement)[0]!);
  await settled();
  await press("tab", /^Satırlar/);
  const box = await screen.findByRole("textbox", { name: /İskonto/ });
  fireEvent.change(box, { target: { value: "%10" } });
  fireEvent.blur(box);
  await screen.findByText(/^İskonto \(%10\)/);
  expect(shop.get("orders.order", order.id)["discount_rate"]).toBe(1_000);
  await press("button", "Geri al");
  await waitFor(() => {
    expect(screen.queryByText(/^İskonto \(%10\)/)).toBeNull();
  });
  expect(shop.get("orders.order", order.id)["discount"]).toBeNull();
});
