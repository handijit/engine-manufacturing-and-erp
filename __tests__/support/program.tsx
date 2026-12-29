// The whole program in a page over a shop's own file: what the screen tests share.
import {
  FIRST_RUN_SEEN,
  TOUR_OFFER_SEEN,
} from "@handijitcom/app-kit/program-react";
import { defineMfgProgram } from "@handijitcom/engine-manufacturing-and-erp";
import { MfgProgram } from "@handijitcom/engine-manufacturing-and-erp/react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";

import type { Shop } from "./shop";

/** Main's own answers; what the page asks of the data goes to the open file. */
const MAIN: Readonly<Record<string, unknown>> = {
  "program:seen": [FIRST_RUN_SEEN, TOUR_OFFER_SEEN],
  "core-theme:get": { source: "light", resolved: "light" },
  "license:get-state": {
    status: "active",
    holder: "Demir Market",
    keyLast4: "ABCD",
    expiresAt: null,
    daysLeft: null,
    lastCheckedAt: null,
    isLocal: true,
    activation: { pending: false, error: null },
  },
  "encryption:state": { status: "off" },
  "update:get-state": { status: "idle" },
};

/** What the preload exposes, with every channel there. */
const every = <Value,>(of: (channel: string) => Value): object =>
  new Proxy(
    {},
    {
      get: (_, channel) => of(String(channel)),
      getOwnPropertyDescriptor: (_, channel) => ({
        configurable: true,
        value: of(String(channel)),
      }),
    }
  );

/** A license that ended: the program reads, prints and exports, and writes nothing. */
const ENDED = {
  "license:get-state": {
    ...(MAIN["license:get-state"] as object),
    status: "expired",
  },
};

/** The whole program in a page, over the shop's file; `own`: other answers of main's. */
const show = (
  shop: Shop,
  own: Readonly<Record<string, unknown>> = {}
): void => {
  const program = defineMfgProgram({
    id: "long-lists",
    name: "Uzun Listeler",
    glyph: "program-frame",
  } as never);
  const invoke = async (channel: string, input?: unknown): Promise<unknown> => {
    if (channel !== "program:invoke") {
      return { ...MAIN, ...own }[channel];
    }
    const asked = input as { channel: string; input?: unknown };
    return shop.answer(asked.channel, asked.input);
  };
  const bridge = { invoke, on: () => () => undefined };
  vi.stubGlobal("desktop", {
    invoke: every((channel) => (input: unknown) => invoke(channel, input)),
    on: every(() => bridge.on),
  });
  render(<MfgProgram program={program} bridge={bridge as never} />);
};

/** What the page asked for has come. */
const settled = (): Promise<void> =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const press = async (
  role: "button" | "link" | "tab",
  name: string | RegExp
): Promise<void> => {
  // A page's tab bears its title, which may be a button's words too: the page's own is meant.
  const found = (await screen.findAllByRole(role, { name })).find(
    (each) => each.closest(".hd-tab-strip") === null
  );
  fireEvent.click(found as HTMLElement);
  await settled();
};
/** The names in a row or a table that lead to a record's page. */
const linksIn = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>("[data-ui-record-link]"),
];
/** Opens a list's row by its record's own name, the first link of the row. */
const open = async (table: string, text: string): Promise<void> => {
  const list = await screen.findByRole("table", { name: table });
  const row = (await within(list).findByText(text)).closest("tr");
  fireEvent.click(linksIn(row as HTMLElement)[0]!);
  await settled();
};
/** A table's rows without its heading, once there are any. */
const rowsIn = async (name: string): Promise<HTMLElement[]> => {
  const table = await screen.findByRole("table", { name });
  await within(table).findAllByRole("cell");
  return within(table).getAllByRole("row").slice(1);
};

export { ENDED, linksIn, open, press, rowsIn, settled, show };
