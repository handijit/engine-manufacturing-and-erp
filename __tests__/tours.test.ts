// The general tour walks the whole sidebar: every item the program has, in the menu's order, then
// what stands under it.
import type { MenuItemId } from "@handijitcom/engine-manufacturing-and-erp";
import { expect, it } from "vitest";

import { MENU } from "../lib/react/menu";
import { toursOf } from "../lib/react/tours";

const ITEMS = Object.keys(MENU) as MenuItemId[];

it.each([
  ["every item", ITEMS],
  ["the items of a program, in its own order", ["today", "staff", "orders"]],
] as const)("tells of %s", (_, menu) => {
  const [general] = toursOf(menu);
  expect(general?.id).toBe("general");
  expect(general?.steps.map(({ id }) => id)).toEqual([
    ...menu,
    "settings",
    "help",
  ]);
  expect(general?.steps.slice(0, -2).map(({ title }) => title)).toEqual(
    menu.map((item) => MENU[item].label)
  );
});
