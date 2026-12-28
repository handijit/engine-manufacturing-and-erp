// Ayarlar › Belge seçenekleri: the workshop switches the logo, the phone, the signature boxes
// and a note on what it issues from then on. A paper issued stays as it was, and a look at
// one keeps nothing.
import { OUTPUT } from "@handijitcom/engine-manufacturing-and-erp";
import { expect, it } from "vitest";

import { DOCUMENT_RULES } from "../../lib/sqlite/document-rules";
import { ONE, openShop } from "../support/shop";
import type { Row } from "../support/shop";

const TODAY = "2026-12-22";
const NOTE = "Bizi tercih ettiğiniz için teşekkürler";
const PHONE = /262\D*111\D*22\D*33/u;
/** What a page prints of the choices. */
const partsOf = (html: string) => ({
  isSigned: !/<body[^>]*hd-without-signs/u.test(html),
  hasNote: html.includes(NOTE),
  hasPhone: PHONE.test(html),
});
const WHOLE = { isSigned: true, hasNote: false, hasPhone: true };
const BARE = { isSigned: false, hasNote: true, hasPhone: false };

const open = () => {
  const shop = openShop();
  const { version } = shop.call<Row>("core.company.get");
  shop.call("core.company.save", {
    version,
    name: "Demir Ticaret",
    phone: "0262 111 22 33",
  });
  const page = (output: string, record: string): string =>
    shop.call<{ html: string }>("outputs.render", { output, record }).html;
  const kept = (): number =>
    shop.engine.read.one<{ n: number }>(
      "SELECT COUNT(*) AS n FROM doctemplate_print"
    )?.n as number;
  const read = () =>
    shop.call<{ choices: object; offered: string[] }>(
      "core.document.choices",
      null
    );
  const choose = (chosen: object): void => {
    shop.call("core.document.choices.save", { ...read().choices, ...chosen });
  };
  const vendor = shop.firm("Çelik Ltd.", "supplier");
  const customer = shop.firm("Yıldız Mobilya");
  const sheet = shop.product({ name: "Sac" });
  const line = { product: sheet.id, quantity: ONE };
  const ordered = (): string =>
    (
      shop.call<Row[]>("purchasing.createOrders", {
        lines: [{ ...line, supplier: vendor.id }],
      })[0] as Row
    ).id;
  const confirm = (order: string): void => {
    shop.call("purchasing.order.confirm", { order });
  };
  const received = (): string =>
    shop.call<Row>("stock.receipt.post", {
      contact: vendor.id,
      date: TODAY,
      lines: [{ ...line, quantity: 5 * ONE }],
    }).id;
  const sent = (): string =>
    shop.call<Row>("orders.shipment.post", {
      contact: customer.id,
      date: TODAY,
      lines: [line],
      reason: "Deneme",
    }).id;
  return { page, kept, read, choose, ordered, confirm, received, sent };
};

it("leaves an issued paper as it was and prints the next one as chosen", () => {
  const { choose, confirm, ordered, page, read, received, sent } = open();
  expect(read().offered).toEqual(["logo", "phone", "signs", "photos", "note"]);
  const order = ordered();
  confirm(order);
  const issued = [
    [OUTPUT.purchaseOrder, order],
    [OUTPUT.receiptSlip, received()],
    [OUTPUT.deliveryNote, sent()],
  ] as const;
  const before = issued.map(([output, id]) => page(output, id));
  expect(before.map(partsOf)).toEqual([WHOLE, WHOLE, WHOLE]);
  // The VAT was once a choice: one kept from then takes nothing off a paper.
  choose({ phone: false, signs: false, vat: false, note: NOTE });
  expect(issued.map(([output, id]) => page(output, id))).toEqual(before);
  const next = ordered();
  confirm(next);
  const [first = ""] = before;
  const vatOf = (html: string) => /KDV[\s\S]{0,120}?\d+,\d{2}/u.exec(html)?.[0];
  expect(vatOf(first)).toBeDefined();
  expect(partsOf(page(OUTPUT.purchaseOrder, next))).toEqual(BARE);
  expect(vatOf(page(OUTPUT.purchaseOrder, next))).toBe(vatOf(first));
  // Goods change hands on these two: their signature boxes stay.
  expect(partsOf(page(OUTPUT.deliveryNote, sent()))).toEqual({
    ...BARE,
    isSigned: true,
  });
  expect(partsOf(page(OUTPUT.receiptSlip, received()))).toEqual({
    isSigned: true,
    hasNote: false,
    hasPhone: false,
  });
});

it("keeps nothing for a look: a draft follows its record and the choices", () => {
  const { choose, confirm, kept, ordered, page } = open();
  const id = ordered();
  const before = kept();
  expect(partsOf(page(OUTPUT.purchaseOrder, id))).toEqual(WHOLE);
  choose({ phone: false, note: NOTE });
  expect(partsOf(page(OUTPUT.purchaseOrder, id))).toMatchObject({
    hasNote: true,
    hasPhone: false,
  });
  expect(kept()).toBe(before);
  confirm(id);
  expect(kept()).toBe(before + 1);
  page(OUTPUT.purchaseOrder, id);
  expect(kept()).toBe(before + 1);
});

it("names only documents the engine prints, each with its own rule", () => {
  expect(Object.values(OUTPUT)).toEqual(
    expect.arrayContaining(Object.keys(DOCUMENT_RULES))
  );
});
