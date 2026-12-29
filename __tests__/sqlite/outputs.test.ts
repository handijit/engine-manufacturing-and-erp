import {
  OUTPUT,
  OUTPUT_NAMES,
} from "@handijitcom/engine-manufacturing-and-erp";
import { describe, expect, it } from "vitest";

import { ONE, openShop } from "../support/shop";
import type { Row, Shop } from "../support/shop";
import { TODAY, workshop } from "../support/workshop";

type Printed = {
  readonly title: string;
  readonly fileName: { of: string | null; document: string; detail: string };
  readonly html: string;
  readonly missing: readonly string[];
};

/** A paper's words without its marks; a paper never leaves a value unsaid. */
const print = (
  shop: Shop,
  output: string,
  record: string,
  params: object = {}
) => {
  const { fileName, html, missing, title } = shop.call<Printed>(
    "outputs.render",
    { output, record, params }
  );
  expect(missing).toEqual([]);
  // A barcode carries its code as the picture's text.
  const words = html
    .replace(/<img[^>]*? alt="([^"]*)"[^>]*>/gu, " $1 ")
    .replace(/<style>.*?<\/style>/gsu, "")
    .replace(/<[^>]+>/gu, " ")
    .replace(/\s+/gu, " ");
  // What "PDF kaydet" names the file after: whose paper, which paper, which number.
  const { detail, document, of } = fileName;
  return { file: [of, document, detail], html, title, words };
};

describe("the papers of the workshop", () => {
  it("send an order out with a barcode for each operation", () => {
    const { made, mount, order, shop } = workshop();
    const { file, html, title, words } = print(shop, OUTPUT.traveler, made.id, {
      images: [{ title: "Tabla", image: "data:image/png;base64,AAAA" }],
    });
    expect(title).toBe("Üretim föyü UE-0001");
    expect(file).toEqual(["Masa", "Üretim föyü", "UE-0001"]);
    for (const said of [
      "OP-UE-0001-1",
      "OP-UE-0001-2",
      "10 dk",
      "20 dk",
      "Vida",
      "40 adet",
      "SIP2026000000001",
      "TEKNİK RESİM",
    ])
      expect(words).toContain(said);
    expect(html).toContain("data:image/png;base64,AAAA");
    expect(print(shop, OUTPUT.traveler, made.id).words).not.toContain(
      "TEKNİK RESİM"
    );
    // A station that is a firm's says so on the order released after it became one.
    shop.save("bom.workcenter", { is_outsource: true }, mount);
    const away = order(1);
    shop.call("workorders.release", { order: away.id, reason: "Deneme" });
    expect(print(shop, OUTPUT.traveler, away.id).words).toContain(
      "Montaj (fason)"
    );
    const draft = order(1);
    expect(
      shop.refused("outputs.render", {
        output: OUTPUT.traveler,
        record: draft.id,
      }).message
    ).toMatch(/Önce emri başlatın/u);
    expect(
      shop.refused("outputs.render", { output: OUTPUT.traveler, record: "yok" })
        .code
    ).toBe("NOT_FOUND");
  });

  it("say where to take each material from, what expires first on top", () => {
    const { detail, order, shop, top } = workshop();
    shop.stockIn(top, 4, { lot: "T-9", expiresOn: "2027-01-05" });
    const { id } = order(12);
    shop.call("workorders.release", { order: id, reason: "Deneme" });
    shop.call("workorders.issue", {
      order: id,
      lines: [
        {
          material: detail(id).materials[1]?.material,
          lot: null,
          quantity: 48 * ONE,
        },
      ],
    });
    const { words } = print(shop, OUTPUT.pickList, id);
    // Twelve tops: the four that expire first, then eight of the lot without a date.
    expect(words).toMatch(/T-9 · 4 adet.*T-1 · 8 adet/u);
    // A lot in quarantine is not offered; screws are taken already.
    expect(words).not.toContain("T-2");
    expect(words).toMatch(/Vida 48 adet 48 adet 0 adet –/u);
  });

  it("print a card for every command, number, reason and person", () => {
    const { shop } = workshop();
    const { file, title, words } = print(shop, OUTPUT.commandCards, "all");
    expect(file).toEqual([null, "Atölye kartları", ""]);
    expect(title).toBe("Atölye kartları");
    for (const code of ["CMD-BASLAT", "NUM-0", "NUM-ONAY", "RSN-", "PER-"])
      expect(words).toContain(code);
    expect(words).toContain("Ali Usta");
    const empty = print(openShop(), OUTPUT.commandCards, "all").words;
    expect(empty).toContain("KOMUTLAR");
    expect(empty).not.toContain("PERSONEL");
  });
});

describe("the papers goods move with", () => {
  it("are kept as first printed, and say when they are cancelled", () => {
    const { customer, shop, table } = workshop();
    const [receipt] = shop.rows("stock.receipt") as [Row];
    const slip = print(shop, OUTPUT.receiptSlip, receipt.id);
    expect(slip.title).toBe("Mal kabul fişi MKB2026000000001");
    expect(slip.file).toEqual([
      "Orman A.Ş.",
      "Mal kabul fişi",
      "MKB2026000000001",
    ]);
    expect(slip.words).toContain("Orman A.Ş.");
    expect(slip.words).toContain("T-1");
    // The workshop's own record: who brought it, on which paper, and no notice for the road.
    expect(slip.words).toContain("Tedarikçi Orman A.Ş.");
    expect(slip.words).toContain("IRS-1");
    for (const absent of ["Sayın", "yerine geçmez", "Teslim tarihi"])
      expect(slip.words).not.toContain(absent);

    const lot = shop.stockIn(table, 10, { lot: "M-1" });
    const pallet = shop.save("trace.package", { kind: "pallet" });
    const box = shop.save("trace.package", { kind: "box", parent: pallet.id });
    const loose = shop.save("trace.package", { kind: "box" });
    for (const each of [box, loose]) {
      shop.call("trace.package.scanIn", {
        package: each.id,
        product: table.id,
        lot,
        quantity: 2 * ONE,
      });
      shop.call("trace.package.close", { package: each.id });
    }
    shop.call("trace.package.close", { package: pallet.id });
    const shipment = shop.call<Row>("orders.shipment.post", {
      contact: customer.id,
      date: TODAY,
      plate: "41 AB 123",
      packages: [pallet.id, loose.id],
    });
    const note = () => print(shop, OUTPUT.deliveryNote, shipment.id);
    const first = note().words;
    expect(first).toContain("yerine geçmez");
    expect(first).toContain("41 AB 123");
    // Two boxes of one lot are one row of goods; the packing list tells the boxes apart.
    expect(first).toMatch(/Lot: M-1 4 adet.*ÇEKİ LİSTESİ/u);
    for (const absent of ["Fiili sevk", "Teslim tarihi"])
      expect(first).not.toContain(absent);
    expect(first).toMatch(/ÇEKİ LİSTESİ.*KL-0002 Koli KL-0001 Masa · M-1/u);
    shop.save("catalog.product", { name: "Yemek masası" }, table);
    shop.call("orders.shipment.setDispatchNo", {
      shipment: shipment.id,
      dispatchNo: "A-15",
    });
    expect(note().words).toContain("A-15");
    expect(note().words).not.toContain("Yemek masası");
    shop.call("orders.shipment.cancel", {
      shipment: shipment.id,
      reason: "Yanlış",
    });
    expect(note().words).toContain("İPTAL EDİLDİ");
    expect(
      shop.refused("outputs.render", {
        output: OUTPUT.receiptSlip,
        record: shipment.id,
      }).code
    ).toBe("NOT_FOUND");
  });

  it("say goods go back to their supplier, and what is ordered of them", () => {
    const { good, shop, top, wood } = workshop();
    const back = shop.call<Row>("stock.return.post", {
      contact: wood.id,
      date: TODAY,
      reason: "damaged",
      lines: [{ product: top.id, lot: good.lot, quantity: ONE }],
    });
    expect(print(shop, OUTPUT.deliveryNote, back.id).words).toContain("T-1");
    const order = shop.save("purchasing.order", {
      contact: wood.id,
      date: TODAY,
      lines: [{ product: top.id, quantity: 5 * ONE, unit_price: 50 * ONE }],
    });
    const form = () => print(shop, OUTPUT.purchaseOrder, order.id);
    expect(form().title).toBe("Tedarikçi sipariş formu");
    expect(form().words).toContain("250,00");
    shop.call("purchasing.order.confirm", { order: order.id });
    expect(form().title).toMatch(/^Tedarikçi sipariş formu SAS/u);
    expect(form().file[0]).toBe("Orman A.Ş.");
    // Bargained over after its approval: the next paper says it, and once more when taken back.
    shop.call("purchasing.order.discount", {
      order: order.id,
      discount: { rate: 1_000 },
    });
    expect(form().words).toMatch(/İskonto \(%10\) -25,00 TL.*270,00 TL/u);
    shop.call("core.undo", {
      step: shop.call<{ step: number }>("core.undo.peek").step,
    });
    expect(form().words).not.toContain("İskonto");
  });

  it("go to a firm with a slip that is no irsaliye", () => {
    const { detail, made, shop } = workshop();
    const vendor = shop.firm("Montaj Ltd.", "subcontractor");
    const job = shop.call<Row>("outsourcing.send", {
      operation: detail(made.id).operations[1]?.id,
      contact: vendor.id,
      quantity: 8 * ONE,
      sentOn: TODAY,
    });
    const slip = () => print(shop, OUTPUT.outsourceSlip, job.id).words;
    expect(slip()).toContain("yerine geçmez");
    expect(slip()).toMatch(/Montaj Ltd\..*Masa.*8 adet/u);
    expect(slip()).not.toContain("İrsaliye no");
    shop.call("outsourcing.setDispatchNo", { job: job.id, dispatchNo: "B-2" });
    expect(slip()).toContain("İrsaliye no: B-2");
    shop.call("outsourcing.cancel", { job: job.id, reason: "Yanlış" });
    expect(slip()).toContain("FS-0001 · İPTAL");
    expect(print(shop, OUTPUT.outsourceSlip, job.id).file).toEqual([
      "Montaj Ltd.",
      "Fason sevk fişi",
      "FS-0001",
    ]);
  });

  it("draw the family tree of a lot both ways", () => {
    const { customer, event, good, made, shop, table } = workshop();
    event(made.id, 2, "start");
    event(made.id, 2, "good", { quantity: 8 });
    const { lot } = shop.call<{ lot: string }>("workorders.receiveOutput", {
      order: made.id,
      quantity: 8 * ONE,
    });
    shop.call("orders.shipment.post", {
      contact: customer.id,
      date: TODAY,
      lines: [{ product: table.id, lot, quantity: 3 * ONE }],
    });
    const forward = print(shop, OUTPUT.genealogy, good.lot);
    expect(forward.title).toBe("Lot izlenebilirlik raporu T-1");
    expect(forward.file).toEqual(["Tabla", "Lot izlenebilirlik raporu", "T-1"]);
    expect(forward.words).toMatch(/İLERİYE.*Masa UE-0001 8 adet/u);
    expect(forward.words).toMatch(/SEVKLER.*Yıldız Mobilya.*3 adet/u);
    expect(forward.words).toMatch(
      /GERİYE.*Bu lot başka lotlardan yapılmadı\./u
    );
    expect(print(shop, OUTPUT.genealogy, lot).words).toMatch(
      /GERİYE.*T-1 Tabla UE-0001 10 adet.*lotsuz Vida/u
    );
  });
});

describe("the papers of quality and machines", () => {
  it("print a control as a form to fill in, then as what was seen", () => {
    const { shop, top } = workshop();
    const plan = shop.save("quality.plan", {
      name: "Kalınlık",
      product: top.id,
      stage: "in_process",
      operation_name: "Kesim",
      sample_count: 2,
      points: [
        {
          name: "Kalınlık",
          kind: "measure",
          unit: "mm",
          lower_limit: 17 * ONE,
          upper_limit: 19 * ONE,
        },
        { name: "Yüzey", kind: "attribute" },
      ],
    });
    const control = shop.call<Row>("quality.inspection.start", {
      plan: plan.id,
    });
    const report = () => print(shop, OUTPUT.inspectionReport, control.id).words;
    expect(print(shop, OUTPUT.inspectionReport, control.id).file[0]).toBe(
      "Tabla"
    );
    expect(report()).toMatch(/Kalınlık 17–19 mm Yüzey Uygun \/ uygun değil/u);
    shop.call("quality.inspection.complete", {
      inspection: control.id,
      readings: [
        { point: 1, sample: 1, value: 18 * ONE },
        { point: 1, sample: 2, value: 20 * ONE },
        { point: 2, sample: 1, ok: true },
        { point: 2, sample: 2, ok: false },
      ],
    });
    expect(report()).toMatch(
      /Kalınlık 17–19 mm 18 20 ✗ Yüzey Uygun \/ uygun değil Uygun Uygun değil/u
    );
  });

  it("tell a nonconformity with its decision, and an action with its blanks", () => {
    const { shop, table } = workshop();
    const [fault] = shop.rows("quality.nonconformity") as [Row];
    const report = () =>
      print(shop, OUTPUT.nonconformityReport, fault.id).words;
    expect(report()).toMatch(/Karar bekliyor.*Tabla çizik geliyor/u);
    shop.call("quality.nonconformity.decide", {
      nonconformity: fault.id,
      decision: "accept",
      note: "Çizik iç yüzde",
    });
    expect(report()).toMatch(/Çizik iç yüzde/u);
    expect(print(shop, OUTPUT.nonconformityReport, fault.id).file).toEqual([
      "Tabla",
      "Uygunsuzluk raporu",
      "UYG-0001",
    ]);
    const [action] = shop.rows("quality.action") as [Row];
    const form = print(shop, OUTPUT.actionForm, action.id);
    expect(form.title).toBe("Düzeltici faaliyet formu DF-0001");
    expect(form.file).toEqual([
      action["subject"],
      "Düzeltici faaliyet formu",
      "DF-0001",
    ]);
    expect(form.words).toContain("UYG-0001");
    const alone = shop.save("quality.action", {
      subject: "Raf düzeni",
      owner: action["owner"],
      due_on: TODAY,
    });
    expect(print(shop, OUTPUT.actionForm, alone.id).words).toContain(
      "Raf düzeni"
    );
    expect(table.id).toBeDefined();
  });

  it("carry a machine's plans, its service and its breakdowns", () => {
    const { plan, shop } = workshop();
    const machines = shop.rows("equipment.equipment");
    const idOf = (name: string) =>
      machines.find((row) => row["name"] === name)?.id as string;
    shop.call("equipment.maintenance.complete", {
      plan: plan?.id,
      doneOn: TODAY,
      work: "Yağlandı",
    });
    expect(print(shop, OUTPUT.equipmentCard, idOf("Testere")).words).toMatch(
      /0 saat.*Yağlama 1 ay.*Yağlandı/u
    );
    expect(
      print(shop, OUTPUT.equipmentCard, idOf("Testere")).file.slice(0, 2)
    ).toEqual(["Testere", "Makine ve kalıp kartı"]);
    expect(print(shop, OUTPUT.equipmentCard, idOf("Matkap")).words).toMatch(
      /ARIZALAR.*Motor durdu.*Kömür değişti/u
    );
    expect(print(shop, OUTPUT.equipmentCard, idOf("Matkap")).words).toMatch(
      /Bakım planı yok\..*Bakım kaydı yok\./u
    );
    const mould = shop.save("equipment.equipment", {
      name: "Kapak",
      kind: "mould",
      plans: [
        {
          name: "Bakım",
          interval: 30,
          interval_unit: "day",
          meter_every: 5000,
        },
        { name: "Bileme", meter_every: 20_000 },
      ],
    });
    expect(print(shop, OUTPUT.equipmentCard, mould.id).words).toMatch(
      /Rafta.*0 baskı.*30 gün ya da 5\.000 sayaç.*Bileme 20\.000 sayaç/u
    );
  });

  it("have a name each", () => {
    expect(Object.keys(OUTPUT_NAMES).sort()).toEqual(
      Object.values(OUTPUT).sort()
    );
  });
});
