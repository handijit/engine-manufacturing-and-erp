import { describe, expect, it } from "vitest";

import { ONE } from "../support/shop";
import { workshop } from "../support/workshop";

type Sheet = {
  readonly title: string;
  readonly html: string;
  readonly widthMm: number;
  readonly heightMm: number;
};

const wordsOf = ({ html }: Sheet): string =>
  html
    .replace(/<style>.*?<\/style>/gsu, "")
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ");
const pagesOf = ({ html }: Sheet): number =>
  html.split('class="hd-sheet').length - 1;

describe("a lot's label", () => {
  it("says the date by its own name, on the size asked for", () => {
    const { good, shop } = workshop();
    const milk = shop.product({
      name: "Süt tozu",
      lot_tracked: true,
      expiry_kind: "use_by",
    });
    const flour = shop.product({
      name: "Un",
      lot_tracked: true,
      expiry_kind: "best_before",
    });
    const expiresOn = "2027-03-01";
    const dated = shop.stockIn(milk, 5, { lot: "S-1", expiresOn });
    const other = shop.stockIn(flour, 5, { lot: "U-1", expiresOn });
    const draw = (items: object[], size?: string) =>
      shop.call<Sheet>("stock.lot.labels", { items, size });
    const small = draw([{ id: good.lot, copies: 3 }, { id: dated }]);
    expect(small).toMatchObject({
      title: "Lot etiketi",
      widthMm: 60,
      heightMm: 40,
    });
    expect(pagesOf(small)).toBe(4);
    expect(wordsOf(small)).toMatch(/Tabla Geliş: 22\.12\.2026 Orman A\.Ş\./u);
    expect(wordsOf(small)).toMatch(
      /Süt tozu.*Son tüketim tarihi: 01\.03\.2027/u
    );
    expect(wordsOf(draw([{ id: other }], "100x50"))).toContain(
      "Tavsiye edilen tüketim tarihi"
    );
    // Fifteen labels: a full sheet of fourteen and one more.
    const sheets = draw([{ id: good.lot, copies: 15 }], "A4");
    expect(sheets).toMatchObject({ widthMm: 210, heightMm: 297 });
    expect(pagesOf(sheets)).toBe(2);
    expect(wordsOf(sheets).match(/Tabla/gu)).toHaveLength(15);
    expect(
      shop.refused("stock.lot.labels", { items: [{ id: "yok" }] }).code
    ).toBe("NOT_FOUND");
  });

  it("says the day it was made when the workshop made it", () => {
    const { event, made, shop } = workshop();
    event(made.id, 2, "start");
    event(made.id, 2, "good", { quantity: 8 });
    const { lot } = shop.call<{ lot: string }>("workorders.receiveOutput", {
      order: made.id,
      quantity: 8 * ONE,
    });
    expect(
      wordsOf(shop.call<Sheet>("stock.lot.labels", { items: [{ id: lot }] }))
    ).toMatch(/Masa Üretim: 22\.12\.2026/u);
  });
});

describe("a package's label", () => {
  it("names what is in it, a pallet with its boxes", () => {
    const { good, screw, shop, top } = workshop();
    const pallet = shop.save("trace.package", { kind: "pallet" });
    const box = shop.save("trace.package", { kind: "box", parent: pallet.id });
    const put = (id: string, line: object) =>
      shop.call("trace.package.scanIn", { package: id, ...line });
    put(box.id, { product: top.id, lot: good.lot, quantity: ONE });
    put(box.id, { product: screw.id, quantity: 4 * ONE });
    put(pallet.id, { product: screw.id, quantity: 9 * ONE });
    const draw = (id: string, size?: string) =>
      wordsOf(
        shop.call<Sheet>("trace.package.labels", { items: [{ id }], size })
      );
    expect(draw(box.id)).toMatch(/Koli Tabla · T-1 · 1 adet Vida · 4 adet/u);
    expect(draw(pallet.id)).toMatch(/Palet · 1 koli.*ve 1 satır daha/u);
    const tall = draw(pallet.id, "100x150");
    expect(tall).toContain("Vida · 9 adet");
    expect(tall).not.toContain("satır daha");
  });
});
