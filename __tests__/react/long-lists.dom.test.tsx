// Lists longer than one page, in the engine's own screens over its own file: how many there are is
// said, and the rest is reached.
import {
  FIRST_RUN_SEEN,
  TOUR_OFFER_SEEN,
} from "@handijitcom/app-kit/program-react";
import { defineMfgProgram } from "@handijitcom/engine-manufacturing-and-erp";
import { MfgProgram } from "@handijitcom/engine-manufacturing-and-erp/react";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Shop } from "../support/shop";
import { multiply } from "../support/volume";

const TODAY = "2026-12-22";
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

/** The whole program in a page, over the shop's file. */
const show = (shop: Shop): void => {
  const program = defineMfgProgram({
    id: "long-lists",
    name: "Uzun Listeler",
    glyph: "program-frame",
  } as never);
  const invoke = async (channel: string, input?: unknown): Promise<unknown> => {
    if (channel !== "program:invoke") {
      return MAIN[channel];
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
  const [found] = await screen.findAllByRole(role, { name });
  fireEvent.click(found as HTMLElement);
  await settled();
};
/** Opens a list's row. */
const open = async (table: string, text: string): Promise<void> => {
  const list = await screen.findByRole("table", { name: table });
  fireEvent.click(await within(list).findByText(text));
  await settled();
};
/** A table's rows without its heading, once there are any. */
const rowsIn = async (name: string): Promise<HTMLElement[]> => {
  const table = await screen.findByRole("table", { name });
  await within(table).findAllByRole("cell");
  return within(table).getAllByRole("row").slice(1);
};
const world = () => {
  const shop = openShop();
  const table = shop.product({
    type: "finished",
    name: "Masa",
    lot_tracked: true,
    expiry_kind: "none",
  });
  const customer = shop.firm("Yıldız Mobilya");
  const order = () =>
    shop.save("orders.order", {
      contact: customer.id,
      date: TODAY,
      due_on: TODAY,
      lines: [{ product: table.id, quantity: ONE }],
    });
  return { order, shop, table };
};

describe("a list longer than one page", () => {
  it("opens every order with the latest one first, and says how many there are", async () => {
    const { order, shop } = world();
    multiply(shop.directory, 130, order);
    show(shop);
    await press("link", "Siparişler");
    await press("tab", /^Tümü/);
    const rows = await rowsIn("Siparişler");
    expect(rows).toHaveLength(100);
    expect(rows[0]?.textContent).toContain("22.12.2026");
    expect(document.body.textContent).toContain("131 kayıttan ilk 100 tanesi");
  });

  it("reaches the first fault of a machine", async () => {
    const { shop } = world();
    const { id: equipment } = shop.save("equipment.equipment", {
      name: "Testere",
      workcenter: shop.station().id,
    });
    multiply(shop.directory, 130, () =>
      shop.save("equipment.breakdown", {
        equipment,
        description: "Motor ısınıyor",
        reported_at: "2026-12-22T08:00:00.000Z",
      })
    );
    show(shop);
    await press("link", "Bakım");
    await press("tab", /^Makineler/);
    await open("Makineler ve kalıplar", "Testere");
    await press("tab", /^Arızalar/);
    expect(await rowsIn("Arızalar")).toHaveLength(100);
    expect(document.body.textContent).toContain("131 kayıttan ilk 100 tanesi");
    await press("button", "Daha fazla göster");
    await waitFor(async () =>
      expect(await rowsIn("Arızalar")).toHaveLength(131)
    );
    expect(document.body.textContent).not.toContain("kayıttan ilk");
  });

  it("offers every closed box and every lot to a shipment", async () => {
    const { order, shop, table } = world();
    let made = 0;
    const lotOf = (name: string): string =>
      shop.stockIn(table, 1, { lot: `${name}${String(++made)}` }) as string;
    const box = (): void => {
      const lot = shop.get("stock.lot", lotOf("K"));
      const { id } = shop.save("trace.package", {});
      shop.call("trace.package.scanIn", {
        package: id,
        quantity: ONE,
        code: lot["lot_no"],
      });
      shop.call("trace.package.close", { package: id });
    };
    // The first one opens the rows the others only add to.
    box();
    multiply(shop.directory, 230, box);
    multiply(shop.directory, 1_010, () => lotOf("S"));
    const { id } = order();
    shop.call("orders.order.confirm", { order: id });
    show(shop);
    await press("link", "Siparişler");
    await press("tab", /^Sevke hazır/);
    await open("Siparişler", "Yıldız Mobilya");
    await press("button", /Sevk et/);
    expect(await rowsIn("Sevke hazır koliler")).toHaveLength(232);
    expect((await rowsIn("Ürünler")).length).toBeGreaterThan(1_010);
  });
});
