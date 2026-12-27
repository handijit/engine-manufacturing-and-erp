// A page that says no says why: `sayError` keeps the sentence of a refusal alone, so a page's own
// sentence is thrown as one (`refusal` of kit.tsx) and never as a plain error.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";

import { open, press, settled, show } from "../support/program";
import { openShop } from "../support/shop";

// jsdom has no sound: a node of it answers whatever it is asked.
const silent: unknown = new Proxy(function silence() {}, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : silent),
  apply: () => silent,
  construct: () => silent as object,
});
beforeEach(() => {
  vi.stubGlobal("AudioContext", silent);
});

const scan = async (code: string): Promise<void> => {
  const box = await screen.findByTestId("scan-box");
  fireEvent.change(box, { target: { value: code } });
  fireEvent.keyDown(box, { key: "Enter" });
  await settled();
};

it("says why a code read at the shipment is not taken", async () => {
  const shop = openShop();
  shop.product({ name: "Vida", barcode: "8690000000012" });
  const box = shop.save("trace.package", {}).code as string;
  show(shop);
  await press("link", "Siparişler");
  await press("tab", /^Sevkler/);
  await press("button", "Sevk et");
  await scan("YOK-1");
  await screen.findByText("YOK-1: Bu kod kayıtlı değil.");
  await scan("8690000000012");
  await screen.findByText("8690000000012: Lot etiketini ya da koliyi okutun.");
  await scan(box);
  await screen.findByText(`${box} henüz kapatılmadı. Önce kapatın.`);
});

it("says why a code read at the count or into a box is not taken", async () => {
  const shop = openShop();
  shop.product({
    name: "Sac",
    barcode: "8690000000029",
    lot_tracked: true,
    expiry_kind: "none",
  });
  const [first, second] = [0, 1].map(
    () => shop.save("trace.package", {}).code as string
  ) as [string, string];
  show(shop);
  await press("link", "Stok");
  await press("tab", "Sayım");
  fireEvent.click(
    await screen.findByRole("combobox", { name: /Sayılan depo/ })
  );
  fireEvent.click(await screen.findByRole("option", { name: /Hammadde/ }));
  await settled();
  await scan("YOK-1");
  await screen.findByText(
    "YOK-1: Lot etiketini ya da ürünün barkodunu okutun."
  );
  await scan("8690000000029");
  await screen.findByText(/Sac lot lot sayılır, lotunun etiketini okutun\./);
  await press("tab", /^Koliler/);
  await open("Koliler", first);
  await scan(second);
  await screen.findByText(`${second}: Koli yalnız palete konur.`);
});

it("throws no plain error with a sentence for the user", () => {
  const root = join(import.meta.dirname, "../../lib/react");
  const thrown = readdirSync(root, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .flatMap((file) =>
      [
        ...readFileSync(join(root, file), "utf8").matchAll(
          /new Error\(\s*(.{0,40})/g
        ),
      ].map(([, words]) => `${file}: ${words as string}`)
    );
  // A definition the program itself got wrong; no user reads it.
  expect(thrown).toEqual([
    expect.stringContaining('rows-table.tsx: `"${field}" is not a table'),
  ]);
});
