// A page with choices above its list opens with the first of them.
import { act, fireEvent, screen } from "@testing-library/react";
import { expect, it } from "vitest";

import { settled, show } from "../support/program";
import { openShop } from "../support/shop";

/** What shows a list's choices: the group, its buttons and how the chosen one is told. */
const GROUPS = [
  ["[role=tablist]", "[role=tab]", "aria-selected"],
  ["[role=radiogroup]", "[role=radio]", "aria-checked"],
] as const;

/** Every menu item's page (settings aside: its choices are the user's own), and every tab bar or row of filter buttons on it whose first one is not the chosen one. */
const wronglyOpened = async (): Promise<{ pages: number; wrong: string[] }> => {
  const names = [
    ...document.querySelectorAll<HTMLAnchorElement>("nav a"),
  ].flatMap(({ textContent }) =>
    textContent === "Ayarlar" ? [] : [textContent]
  );
  const wrong: string[] = [];
  for (const name of names) {
    const link = [
      ...document.querySelectorAll<HTMLAnchorElement>("nav a"),
    ].find((one) => one.textContent === name);
    fireEvent.click(link as HTMLElement);
    await screen.findByRole("heading", { name: name ?? "" });
    await act(() => new Promise((resolve) => setTimeout(resolve, 60)));
    for (const [group, button, chosen] of GROUPS)
      for (const bar of document.querySelectorAll(group)) {
        const [first] = bar.querySelectorAll(button);
        if (first !== undefined && first.getAttribute(chosen) !== "true")
          wrong.push(`${name}: ${bar.textContent}`);
      }
  }
  return { pages: names.length, wrong };
};

it("opens every page with its first button", async () => {
  show(openShop());
  await settled();
  const { pages, wrong } = await wronglyOpened();
  expect(pages).toBeGreaterThan(6);
  expect(wrong).toEqual([]);
});
