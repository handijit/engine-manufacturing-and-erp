import {
  operationCode,
  OUTPUT,
  SCAN_COMMANDS,
  SCAN_KEYS,
  scanCode,
} from "@handijitcom/engine-manufacturing-and-erp";

import { usableRows } from "../goods";
import { refuse } from "../kit";
import { ONE } from "../recipes";
import type { MfgWorld } from "../world";
import { fields, paper, paperOutput, quantity, signs, table } from "./paper";
import type { PaperReader } from "./reader";

/** A photo or a drawing as main hands it in (`params.images`), read where the files are. */
type PrintedImage = { readonly title: string; readonly image: string };
type OperationLine = {
  readonly seq: number;
  readonly name: string;
  readonly workcenterName: string;
  readonly isOutsource: boolean;
  readonly setupMinutes: number;
  readonly unitSeconds: number;
};
type MaterialLine = {
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly operation: number | null;
  readonly required: number;
  readonly issued: number;
};
type Detail = {
  readonly operations: readonly OperationLine[];
  readonly materials: readonly MaterialLine[];
};

const CODES = `.mfg-head{display:flex;gap:4mm;align-items:flex-start}
.mfg-head>.hd-boxes{flex:1}
.mfg-head>img{width:24mm;height:24mm;flex:none}
.mfg-bars{height:10mm;max-width:52mm}
.mfg-codes td{vertical-align:middle}
.mfg-write{min-width:16mm}
.mfg-cards{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;margin:2mm 0 4mm}
.mfg-card{border:0.2mm dashed currentColor;padding:3mm;text-align:center;break-inside:avoid}
.mfg-card img{height:14mm;max-width:100%;margin:0 auto 1.5mm}
.mfg-card strong{display:block;font-size:12pt}`;

const HEAD = `<div class="mfg-head">
${fields(
  ["Ürün", "{{order.product_name}}", 2],
  ["Miktar", quantity("order.planned_qty", "unit")],
  ["Termin", "{{order.due_on | day}}"],
  ["Müşteri", "{{order.contact_name}}", 2],
  ["Müşteri siparişi", "{{order.order_number}}"],
  ["Reçete sürümü", "{{order.revision}}"],
  ["Başladı", "{{order.released_at | datetime}}", 2]
)}
<img class="hd-code" alt="" src="{{order.code | qr}}">
</div>
{{#if order.note}}<p class="hd-note hd-text">{{order.note}}</p>{{/if}}`;

const TRAVELER = paper(
  OUTPUT.traveler,
  [
    HEAD,
    `<div class="mfg-codes">${table(
      "01 · OPERASYONLAR",
      ["operations", "step"],
      [
        { label: "Sıra", value: "{{step.seq}}" },
        {
          label: "Operasyon",
          value:
            '{{step.name}}<br><span class="hd-muted">{{step.station}}</span>',
        },
        { label: "Süre", value: "{{step.minutes}} dk", isNumber: true },
        {
          label: "Okutun",
          value:
            '<img class="hd-code mfg-bars" alt="{{step.code}}" src="{{step.code | barcode}}">',
        },
        { label: "Sağlam", value: '<div class="mfg-write"></div>' },
        { label: "Fire", value: '<div class="mfg-write"></div>' },
      ]
    )}</div>`,
    table(
      "02 · MALZEMELER",
      ["materials", "line"],
      [
        { label: "Kod", value: "{{line.code}}" },
        { label: "Malzeme", value: "{{line.name}}" },
        { label: "Operasyon", value: '{{line.operation | default:"–"}}' },
        {
          label: "Gereken",
          value: quantity("line.required", "line.unit"),
          isNumber: true,
        },
      ]
    ),
    `{{#if photos}}
<div class="hd-section">03 · TEKNİK RESİM</div>
<div class="hd-photos">
{{#each photos as photo}}<figure class="hd-photo"><img class="hd-photo__image" src="{{photo.image | image}}"><figcaption class="hd-photo__caption">{{photo.title}}</figcaption></figure>
{{/each}}</div>
{{/if}}`,
  ],
  { css: CODES }
);

const PICK_LIST = paper(
  OUTPUT.pickList,
  [
    HEAD,
    table(
      "01 · ÇEKİLECEK MALZEMELER",
      ["materials", "line"],
      [
        { label: "Kod", value: "{{line.code}}" },
        { label: "Malzeme", value: "{{line.name}}" },
        {
          label: "Gereken",
          value: quantity("line.required", "line.unit"),
          isNumber: true,
        },
        {
          label: "Çekilen",
          value: quantity("line.issued", "line.unit"),
          isNumber: true,
        },
        {
          label: "Kalan",
          value: quantity("line.left", "line.unit"),
          isNumber: true,
        },
        {
          label: "Nereden",
          value:
            '{{#each line.places as place}}<div>{{place.warehouse}}{{#if place.lot}} · <span class="hd-mono">{{place.lot}}</span>{{/if}} · {{place.quantity | quantity:4:line.unit}}</div>{{/each}}{{#unless line.places}}–{{/unless}}',
        },
        { label: "Alındı", value: '<div class="mfg-write"></div>' },
      ]
    ),
    signs("Malzemeyi veren", "Malzemeyi alan"),
  ],
  { css: CODES }
);

const COMMAND_CARDS = paper(
  OUTPUT.commandCards,
  [
    `<p>Kartları kesip istasyona asın. Sıra: föydeki operasyon, personel kartı, komut, gerekirse neden ve adet, sonra Onay.</p>
{{#each groups as group}}
<div class="hd-section">{{group.title}}</div>
<div class="mfg-cards">
{{#each group.cards as card}}<div class="mfg-card"><img class="hd-code" alt="{{card.code}}" src="{{card.code | barcode}}"><strong>{{card.label}}</strong></div>
{{/each}}</div>
{{/each}}`,
  ],
  { css: CODES }
);

type Standing = {
  readonly product: string;
  readonly warehouse: string;
  readonly lot: string | null;
  readonly quantity: number;
};

/** The papers of the workshop: an order's föy, what to take for it, and the cards to scan. */
const registerProductionPapers = (
  { clock, headOf, outputs, read }: MfgWorld,
  { ask, need }: PaperReader
): void => {
  const orderOf = (id: string) => {
    const order = need("work_order", id);
    if (order["status"] === "draft")
      refuse(
        "WRONG_STATUS",
        "Taslak emrin föyü ve çekme listesi basılmaz. Önce emri başlatın."
      );
    return order;
  };
  const number = (id: string): string => orderOf(id)["code"] as string;
  const detailOf = (order: string): Detail =>
    ask<Detail>("workorders.detail", { order });

  /** Where the materials stand, what expires first on top. */
  const standing = (products: readonly string[]): readonly Standing[] =>
    read.all<Standing>(
      `SELECT v.product_id AS product, w.name AS warehouse, l.lot_no AS lot, SUM(b.quantity) AS quantity
        FROM ${usableRows(clock.today())} AND v.product_id IN (SELECT value FROM json_each(?))
        GROUP BY v.product_id, w.id, l.id HAVING SUM(b.quantity) > 0
        ORDER BY IFNULL(l.expires_on, '9'), l.created_at, w.name_sort`,
      JSON.stringify(products)
    );

  outputs.register(
    paperOutput(OUTPUT.traveler, {
      template: TRAVELER,
      of: ["order", "product_name"],
      number,
      data: (id, { images }) => {
        const order = orderOf(id);
        const { materials, operations } = detailOf(id);
        const planned = order["planned_qty"] as number;
        return {
          order,
          unit: headOf(order["product"] as string).unit,
          operations: operations.map((step) => ({
            seq: step.seq,
            name: step.name,
            station: step.isOutsource
              ? `${step.workcenterName} (fason)`
              : step.workcenterName,
            minutes: Math.ceil(
              step.setupMinutes + (step.unitSeconds * planned) / ONE / 60
            ),
            code: operationCode(order["code"] as string, step.seq),
          })),
          materials,
          photos: (images as readonly PrintedImage[] | undefined) ?? [],
        };
      },
    })
  );
  outputs.register(
    paperOutput(OUTPUT.pickList, {
      template: PICK_LIST,
      of: ["order", "product_name"],
      number,
      data: (id) => {
        const order = orderOf(id);
        const { materials } = detailOf(id);
        const there = standing(materials.map(({ product }) => product));
        return {
          order,
          unit: headOf(order["product"] as string).unit,
          materials: materials.map((line) => {
            const left = Math.max(0, line.required - line.issued);
            let rest = left;
            return {
              ...line,
              left,
              places: there.flatMap(
                ({ lot, product, quantity: n, warehouse }) => {
                  const part = product === line.product ? Math.min(rest, n) : 0;
                  rest -= part;
                  return part === 0 ? [] : [{ warehouse, lot, quantity: part }];
                }
              ),
            };
          }),
        };
      },
    })
  );
  outputs.register(
    paperOutput(OUTPUT.commandCards, {
      template: COMMAND_CARDS,
      number: () => "",
      data: () => {
        const reasons = (kind: string) =>
          read
            .all<{ code: string; name: string }>(
              "SELECT code, name FROM mfg_reason WHERE kind = ? AND deleted_at IS NULL ORDER BY code_key",
              kind
            )
            .map(({ code, name }) => ({
              label: name,
              code: scanCode("reason", code),
            }));
        return {
          groups: [
            {
              title: "KOMUTLAR",
              cards: Object.entries(SCAN_COMMANDS).map(([code, { label }]) => ({
                label,
                code: scanCode("command", code),
              })),
            },
            {
              title: "ADET",
              cards: [
                ...Array.from({ length: 10 }, (_, digit) => ({
                  label: String(digit),
                  code: scanCode("number", String(digit)),
                })),
                ...Object.entries(SCAN_KEYS).map(([code, label]) => ({
                  label,
                  code: scanCode("number", code),
                })),
              ],
            },
            { title: "FİRE NEDENLERİ", cards: reasons("scrap") },
            { title: "DURUŞ NEDENLERİ", cards: reasons("downtime") },
            {
              title: "PERSONEL",
              cards: read
                .all<{ code: string; name: string }>(
                  `SELECT s.code, c.name FROM employee_staff s JOIN party_contact c ON c.id = s.contact_id
                    WHERE s.deleted_at IS NULL AND s.status = 'active' ORDER BY c.name_sort`
                )
                .map(({ code, name }) => ({
                  label: name,
                  code: scanCode("employee", code),
                })),
            },
          ].filter(({ cards }) => cards.length > 0),
        };
      },
    })
  );
};

export { registerProductionPapers };
