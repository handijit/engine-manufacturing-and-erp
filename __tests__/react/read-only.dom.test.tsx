// A program whose license ended opens no form: neither by its button, nor by F3, nor from the help.
import {
  act,
  cleanup,
  fireEvent,
  screen,
  within,
} from "@testing-library/react";
import { LICENSE_TEXTS } from "@handijitcom/license";
import { expect, it } from "vitest";

import { ENDED, press, settled, show } from "../support/program";
import { openShop } from "../support/shop";

const WHY = LICENSE_TEXTS.readOnlyTooltip;

const pressF3 = async (): Promise<void> => {
  act(() => {
    fireEvent.keyDown(document.body, { key: "F3", code: "F3" });
  });
  await settled();
};
/** Follows the link of the help's article on receipts. */
const followHelp = async (): Promise<void> => {
  await press("link", "Yardım");
  await press("button", /Mal kabul yapmak/);
  await press("button", "Bu ekrana git");
};
const opened = async (own?: Readonly<Record<string, unknown>>) => {
  show(openShop(), own);
  await screen.findByRole("heading", { level: 1, name: "Bugün" });
  await settled();
};

it("opens the receipt by F3 and from the help while it is licensed", async () => {
  await opened();
  await pressF3();
  await screen.findByTestId("new-receipt");
  cleanup();
  await opened();
  await followHelp();
  await screen.findByTestId("new-receipt");
});

it("says by F3 why the receipt does not open, once, and stays where it is", async () => {
  await opened(ENDED);
  await press("link", "Personel");
  await pressF3();
  await pressF3();
  expect(await screen.findAllByText(WHY)).toHaveLength(1);
  expect(screen.queryByTestId("new-receipt")).toBeNull();
  screen.getByRole("heading", { level: 1, name: "Personel" });
  // The notice outlives this page: it is closed for the next one.
  await press("button", "Bildirimi kapat");
});

it("says the same for the help's link and returns to the screen it was asked on", async () => {
  await opened(ENDED);
  await press("link", "Personel");
  await followHelp();
  screen.getByText(WHY);
  expect(screen.queryByTestId("new-receipt")).toBeNull();
  screen.getByRole("heading", { level: 1, name: "Personel" });
});

it("greys the buttons of a receipt and of a shipment", async () => {
  await opened(ENDED);
  for (const [page, tab, name] of [
    ["Stok", /^Mal kabuller/, "Mal kabul"],
    ["Siparişler", /^Sevkler/, "Sevk et"],
  ] as const) {
    await press("link", page);
    await press("tab", tab);
    const buttons = within(screen.getByRole("main")).getAllByRole("button", {
      name,
    });
    for (const button of buttons)
      expect(button.closest("[data-read-only]"), name).not.toBeNull();
    expect(buttons.every((each) => each.matches(":disabled"))).toBe(true);
  }
});
