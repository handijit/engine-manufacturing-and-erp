// The tour of an order ends on a button, wherever the orders' page was left: an order given up has
// nothing to press.
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { expect, it, onTestFinished } from "vitest";

import { press, show } from "../support/program";
import { tableShop } from "../support/shop";

/** A page opened out of a list, and the tour's card on it. */
const WAIT = { timeout: 10_000 };
/** What the browser answers and jsdom does not: a tab behind the open one is not displayed. */
const isShown = (element: Element): boolean =>
  getComputedStyle(element).display !== "none" &&
  (element.parentElement === null || isShown(element.parentElement));

it("shows the next step of a waiting order, the page left on every order", async () => {
  Object.assign(Element.prototype, {
    checkVisibility(this: Element): boolean {
      return isShown(this);
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(Element.prototype, "checkVisibility");
  });
  const { order, shop } = tableShop();
  // Given up before it and after it: one of them is the first of "Tümü".
  const released = (day: string) => {
    const made = order(1, { due_on: day });
    shop.call("workorders.release", { order: made.id, reason: "Yolda" });
    return made;
  };
  const before = released("2027-01-01");
  const waits = released("2027-01-02");
  for (const { id } of [before, released("2027-01-03")])
    shop.call("workorders.cancel", { order: id, reason: "Vazgeçildi" });
  show(shop);
  await press("link", "Üretim emirleri");
  await press("tab", /^Tümü/);
  await press("link", "Yardım");
  fireEvent.click(
    await screen.findByRole("button", { name: /^Siparişten üretime geçin/ })
  );
  const step = (title: string): Promise<HTMLElement> =>
    waitFor(() => {
      const card = [
        ...document.querySelectorAll<HTMLElement>("[data-ui-tour]"),
      ].find((each) => each.querySelector("h2")?.textContent === title);
      expect(card).toBeDefined();
      return card as HTMLElement;
    }, WAIT);
  fireEvent.click(
    within(await step("Siparişi yazın")).getByRole("button", { name: "İleri" })
  );
  // Were there no button, the step would be passed over and the tour closed.
  await step("Biteni girin");
  await screen.findByRole("heading", {
    name: new RegExp(`^${String(waits["code"])}`),
  });
  expect(
    screen.getByRole("button", { name: /^(Mamul gir|Malzeme çek)$/ })
  ).toBeDefined();
}, 60_000);
