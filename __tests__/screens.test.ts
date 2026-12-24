/// <reference types="vite/client" />
// What the engine's other tests do not see: main passes on only the channels of the list, a dialog
// that is not the kit's drops what is typed in it without a question, and a screen that is there
// without a module does not call it unasked.
import {
  auditDialogs,
  auditEngineChannels,
} from "@handijitcom/engine-kit/testing";
import {
  MFG_CHANNELS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { expect, it } from "vitest";

import { openShop } from "./support/shop";

const PAGES = import.meta.glob<string>("../lib/react/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

it("lists every operation of the data process, and the screens call only listed ones", () => {
  expect(
    auditEngineChannels({
      channels: MFG_CHANNELS,
      operations: openShop().engine.ops,
      pages: PAGES,
      // The report the tile of the day opens is named as an operation is.
      names: [...Object.keys(SETTING_DEFAULTS), "shopfloor.daily"],
    })
  ).toEqual([]);
});

it("asks before what is typed in a dialog is dropped", () => {
  expect(auditDialogs({ pages: PAGES })).toEqual([]);
});

/** The screens a module has to itself: opened only from a menu item of its own. */
const OWN_PAGES: Readonly<Record<string, readonly string[]>> = {
  quality: ["QualityPages"],
  equipment: ["MaintenancePages"],
  purchasing: ["PurchasingPages"],
  outsourcing: ["WorkshopPages"],
};

it("asks whether the program has a module before a shared screen calls it", () => {
  expect(
    Object.entries(OWN_PAGES).flatMap(([module, own]) =>
      Object.entries(PAGES)
        .filter(
          ([path, source]) =>
            !own.some((page) => path.endsWith(`/${page}.tsx`)) &&
            new RegExp(`"${module}\\.[a-z]`).test(source) &&
            !source.includes(`has("${module}")`)
        )
        .map(([path]) => `${path}: ${module}`)
    )
  ).toEqual([
    // The cells of a module's records stand only on its own lists.
    "../lib/react/cells.tsx: purchasing",
    // Purchasing's own page draws the end of its orders.
    "../lib/react/order-vat.tsx: purchasing",
    // A receipt knows of an order only when purchasing's own page opened it.
    "../lib/react/pages/ReceiptPages.tsx: purchasing",
    "../lib/react/cells.tsx: outsourcing",
  ]);
});
