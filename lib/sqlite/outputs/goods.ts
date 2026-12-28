import type { TemplateDefinition } from "@handijitcom/doc-template";
import {
  commercialDocumentLiveData,
  commercialDocumentPrintData,
  commercialDocumentTemplates,
  mergeCommercialDocumentTexts,
} from "@handijitcom/domain-commercial-document";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import {
  labelOf,
  LOT_STATE_OPTIONS,
  OUTPUT,
  OUTPUT_NAMES,
  PACKAGE_KIND_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";

import { refuse } from "../kit";
import type { Packages } from "../packages";
import type { PaperType } from "../papers";
import { SUPPLIER_RETURN } from "../papers";
import { DEEPEST } from "../trace";
import type { TraceNode, TraceShipment } from "../trace";
import type { MfgWorld } from "../world";
import {
  fields,
  paper,
  paperOutput,
  printedText,
  quantity,
  signs,
  table,
} from "./paper";
import type { PaperReader } from "./reader";

const TEXTS = mergeCommercialDocumentTexts({
  types: {
    [SUPPLIER_RETURN.id]: "Tedarikçiye iade",
    purchase_order: OUTPUT_NAMES[OUTPUT.purchaseOrder] as string,
  },
});

const PACKING = `{{#if packages}}
<div class="hd-section">ÇEKİ LİSTESİ</div>
<table class="hd-table">
<thead><tr><th>Koli</th><th>Tür</th><th>Palet</th><th>İçindekiler</th></tr></thead>
<tbody>
{{#each packages as box}}<tr><td class="hd-mono">{{box.code}}</td><td>{{box.kind}}</td><td>{{box.pallet | default:"–"}}</td><td>{{#each box.lines as line}}<div>{{line.name}}{{#if line.lotNo}} · {{line.lotNo}}{{/if}} · {{line.quantity | quantity:4:line.unit}}</div>{{/each}}</td></tr>
{{/each}}</tbody>
</table>
{{/if}}`;

const OUTSOURCE_SLIP = paper(
  OUTPUT.outsourceSlip,
  [
    `<div class="hd-boxes"><div class="hd-field hd-field--4 hd-field--accent"><span class="hd-field__label">Sevk irsaliyesi</span><span class="hd-field__value">Bu fiş e-İrsaliye ya da matbu sevk irsaliyesi değildir; yerine geçmez.{{#if facts.dispatchNo}}<br>İrsaliye no: <span class="hd-mono">{{facts.dispatchNo}}</span>{{/if}}</span></div></div>`,
    fields(
      ["Firma", "{{job.vendor_name}}", 2],
      ["Gönderim", "{{job.sent_on | day}}"],
      ["Beklenen dönüş", '{{job.expected_on | day | default:"–"}}'],
      ["Üretim emri", "{{job.order_code}}"],
      ["Ürün", "{{product}}", 2],
      ["Yapılacak iş", "{{job.operation_name}}"]
    ),
    `<table class="hd-totals"><tr><td>Gönderilen miktar</td><td>${quantity("job.sent_qty", "unit")}</td></tr></table>`,
    '{{#if job.note}}<p class="hd-note hd-text">{{job.note}}</p>{{/if}}',
    signs("Teslim eden", "Teslim alan"),
  ],
  { size: "A5" }
);

const TREE_CELLS = [
  {
    label: "Lot",
    value: '{{node.indent}}<span class="hd-mono">{{node.lotNo}}</span>',
  },
  { label: "Ürün", value: "{{node.name}}" },
  { label: "Üretim emri", value: '{{node.orderCode | default:"–"}}' },
  {
    label: "Miktar",
    value:
      "{{#if node.quantity}}{{node.quantity | quantity:4:node.unit}}{{/if}}",
    isNumber: true,
  },
  { label: "Durum", value: "{{node.state}}" },
];
const GENEALOGY = paper(OUTPUT.genealogy, [
  fields(
    ["Lot", "{{lot.lot_no}}"],
    ["Ürün", "{{lot.product_name}}", 2],
    ["Durum", "{{state}}"],
    ["Stoğa giriş", '{{lot.came_on | day | default:"–"}}'],
    ["Üretim", '{{lot.produced_on | day | default:"–"}}'],
    ["{{expiryName}}", '{{lot.expires_on | day | default:"–"}}'],
    ["Tedarikçi", '{{lot.supplier_name | default:"–"}}'],
    ["Rapor tarihi", "{{printedOn | day}}"]
  ),
  table(
    "GERİYE · NELERDEN YAPILDI",
    ["back", "node"],
    TREE_CELLS,
    "Bu lot başka lotlardan yapılmadı."
  ),
  table(
    "İLERİYE · NEREYE GİTTİ",
    ["forward", "node"],
    TREE_CELLS,
    "Bu lot henüz bir üretimde kullanılmadı."
  ),
  table(
    "SEVKLER",
    ["shipments", "row"],
    [
      { label: "Tarih", value: "{{row.date | day}}" },
      { label: "Sevk", value: "{{row.number}}" },
      { label: "Müşteri", value: "{{row.contactName}}" },
      { label: "Lot", value: "{{row.lotNo}}" },
      {
        label: "Miktar",
        value: quantity("row.quantity", "row.unit"),
        isNumber: true,
      },
    ],
    "Bu lottan sevk yapılmadı."
  ),
]);

/** The commercial documents' layouts under the engine's own names. */
const TEMPLATES = commercialDocumentTemplates(TEXTS);
const named = (
  output: string,
  template: TemplateDefinition,
  source = template.source
): TemplateDefinition => ({
  ...template,
  key: `mfg.${output}`,
  name: OUTPUT_NAMES[output] as string,
  source,
});

/** The papers goods come and go with, and the family tree of a lot. */
const registerGoodsPapers = (
  { clock, documents, headOf, outputs }: MfgWorld,
  { ask, expiryName, need }: PaperReader,
  { packages }: { readonly packages: Packages }
): void => {
  const paperOf = (id: string, types: readonly PaperType[]) => {
    const found = documents.get(id);
    return found === null || !(types as readonly string[]).includes(found.type)
      ? refuse("NOT_FOUND", "Kayıt bulunamadı.")
      : found;
  };
  /** A document's paper: kept as first printed once it is final. */
  const register = (
    code: string,
    types: readonly PaperType[],
    template: TemplateDefinition,
    more: (document: CommercialDocument) => object = () => ({})
  ): void => {
    const get = (id: string) => paperOf(id, types);
    outputs.register({
      code,
      layouts: { A4: template },
      title: (id) =>
        [OUTPUT_NAMES[code], get(id).number].filter(Boolean).join(" "),
      fileName: (id, _params, printed) => ({
        of: printedText(printed, ["party", "name"]),
        document: OUTPUT_NAMES[code] as string,
        detail: get(id).number,
      }),
      data: (id, company) => ({
        ...commercialDocumentPrintData(get(id), { company, texts: TEXTS }),
        ...more(get(id)),
      }),
      frozen: (id) => get(id).storedStatus === "final",
      live: (id) => commercialDocumentLiveData(get(id), { texts: TEXTS }),
    });
  };
  register(
    OUTPUT.receiptSlip,
    ["purchase_dispatch"],
    named(OUTPUT.receiptSlip, TEMPLATES.dispatch)
  );
  register(
    OUTPUT.purchaseOrder,
    ["purchase_order"],
    named(OUTPUT.purchaseOrder, TEMPLATES.offer)
  );
  register(
    OUTPUT.deliveryNote,
    ["sales_dispatch", "supplier_return"],
    named(
      OUTPUT.deliveryNote,
      TEMPLATES.dispatch,
      TEMPLATES.dispatch.source.replace(
        "{{> footer}}",
        `${PACKING}\n{{> footer}}`
      )
    ),
    ({ id }) => {
      const boxes = packages.of(id);
      const codes = new Map(boxes.map((box) => [box.id, box.code]));
      return {
        // A pallet that only carries boxes is named beside them.
        packages: boxes
          .filter(({ lines }) => lines.length > 0)
          .map(({ code, kind, lines, parent }) => ({
            code,
            lines,
            kind: labelOf(PACKAGE_KIND_OPTIONS, kind),
            pallet: parent === null ? null : codes.get(parent),
          })),
      };
    }
  );

  const jobOf = (id: string) => need("outsource_job", id);
  outputs.register(
    paperOutput(OUTPUT.outsourceSlip, {
      template: OUTSOURCE_SLIP,
      of: ["job", "vendor_name"],
      number: (id) => jobOf(id)["code"] as string,
      data: (id) => {
        const job = jobOf(id);
        const { order } = ask<{ order: string }>("outsourcing.detail", {
          job: id,
        });
        const head = headOf(need("work_order", order)["product"] as string);
        return { job, product: head.name, unit: head.unit };
      },
      frozen: () => true,
      live: (id) => {
        const { code, dispatch_no: dispatchNo, status } = jobOf(id);
        return {
          facts: { dispatchNo },
          document: {
            subtitle:
              status === "cancelled"
                ? `${code as string} · İPTAL`
                : (code as string),
          },
        };
      },
    })
  );

  const lotOf = (id: string) => need("lot", id);
  outputs.register(
    paperOutput(OUTPUT.genealogy, {
      template: GENEALOGY,
      of: ["lot", "product_name"],
      number: (id) => lotOf(id)["lot_no"] as string,
      data: (id) => {
        const lot = lotOf(id);
        const treeOf = (direction: "back" | "forward") =>
          ask<{
            nodes: readonly TraceNode[];
            shipments: readonly TraceShipment[];
          }>("trace.genealogy", { lot: id, direction, depth: DEEPEST });
        const rows = (nodes: readonly TraceNode[]) =>
          nodes
            .filter(({ level }) => level > 0)
            .sort((a, b) => a.path.localeCompare(b.path))
            .map(({ level, lotNo, state, ...node }) => ({
              ...node,
              indent: "  ".repeat(level - 1),
              lotNo: lotNo ?? "lotsuz",
              state: state === null ? "" : labelOf(LOT_STATE_OPTIONS, state),
            }));
        const forward = treeOf("forward");
        return {
          lot,
          expiryName: expiryName(lot),
          state: labelOf(LOT_STATE_OPTIONS, lot["state"] as string),
          printedOn: clock.today(),
          back: rows(treeOf("back").nodes),
          forward: rows(forward.nodes),
          shipments: forward.shipments,
        };
      },
    })
  );
};

export { registerGoodsPapers };
