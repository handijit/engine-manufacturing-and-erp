import { formatMoney } from "@handijitcom/app-kit";
import type { Kurus } from "@handijitcom/decimal";
import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { fieldOf, operation } from "@handijitcom/engine-kit/sqlite";
import type { AnyOperationSpec } from "@handijitcom/engine-kit/sqlite";
import type {
  CommercialDocument,
  DocumentDiscount,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import { z } from "zod";

import { IN, refuse } from "./kit";
import type { Papers } from "./papers";
import type { MfgWorld, ProductHead } from "./world";

type LineValue = {
  readonly product: string;
  readonly quantity: number;
  readonly unit_price?: number | null;
};

/** The form of an order, a customer's or a supplier's: a draft is free to change, no other is. */
const orderForm = (
  { documents, headsOf }: Pick<MfgWorld, "documents" | "headsOf">,
  {
    get,
    papers,
    priceOf,
    reference,
    type,
  }: {
    readonly get: RecordService["get"];
    readonly papers: Papers;
    readonly type: "purchase_order" | "sales_order";
    /** The field of the other side's own number. */
    readonly reference?: string;
    /** A card's price for a line that says none. */
    readonly priceOf: (head: ProductHead) => number | null;
  }
): Pick<RecordService, "remove" | "restore" | "save"> => ({
  save: ({ id, values, version }, previous) => {
    const value = fieldOf(values, previous);
    if (id !== null && papers.get(id, type).storedStatus === "final")
      refuse(
        "WRONG_STATUS",
        "Onaylanan sipariş değişmez. Terminini Termini değiştir ile yazın; gerisi için iptal edip yenisini açın."
      );
    const rows = value("lines") as readonly LineValue[];
    // The VAT chosen at the end of a draft stays with its products while the rest of it changes.
    const chosen = new Map(
      id === null
        ? []
        : papers
            .linesOf(papers.get(id, type))
            .map(({ head, line }) => [head.productId, line])
    );
    const heads = headsOf(rows.map(({ product }) => product));
    return papers.draft(
      type,
      {
        contact: value("contact") as string,
        date: value("date") as string,
        dueOn: (value("due_on") ?? null) as string | null,
        reference:
          reference === undefined
            ? null
            : ((value(reference) ?? null) as string | null),
        note: (value("note") ?? null) as string | null,
        lines: rows.map(({ product, quantity, unit_price: unitPrice }) => {
          const head =
            heads.get(product) ?? refuse("NOT_FOUND", "Ürün bulunamadı.");
          return papers.line({
            head,
            quantity,
            unitPrice: unitPrice ?? priceOf(head),
            vatRate: chosen.get(product)?.vatRate ?? null,
            exemptionCode: chosen.get(product)?.exemptionCode ?? null,
            withholding: chosen.get(product)?.withholding ?? null,
            source: null,
          });
        }),
      },
      id === null ? null : { id, version: version as number }
    ).id;
  },
  remove: ({ id, version }) => {
    if (papers.get(id, type).storedStatus === "final")
      refuse(
        "WRONG_STATUS",
        "Onaylanan sipariş silinmez; iptal edilir ya da kapatılır."
      );
    documents.removeDraft(id, version);
  },
  restore: ({ id, version }) => {
    documents.restoreDraft(id, version);
    return get(id) as RecordServiceRow;
  },
});

const inOrder = z.object({ order: IN.id });
const percent = z.number().int().min(0).max(10_000);
/** The VAT at the end of an order as its section says it: a rate for each line. */
const vatInput = inOrder.extend({
  lines: z
    .array(
      z.object({
        line: IN.id,
        vatRate: percent,
        exemptionCode: z.string().max(10).nullable().default(null),
        withholding: z
          .object({
            code: z.string().max(10),
            numerator: z.number().int().optional(),
            denominator: z.number().int().optional(),
          })
          .nullable()
          .default(null),
      })
    )
    .max(500),
  /** Where the other side's VAT is not the one worked out, a rate each. */
  vatCorrections: z
    .array(
      z.object({
        rate: percent,
        difference: z.number().int(),
        base: z.number().int(),
      })
    )
    .max(20)
    .default([]),
});
/** The discount of the whole order: an amount, or a rate the lines are counted by anew. */
const discountInput = inOrder.extend({
  discount: z
    .union([
      z.strictObject({ amount: z.number().int().positive() }),
      z.strictObject({ rate: percent.min(1, "Oranı yazın.") }),
    ])
    .nullable(),
});
const why = z.string().trim().min(1, "Nedenini yazın.").max(300);
/** Why a paper is closed, cancelled or opened again, or an entry taken back: left out, the record says so. */
const whyIfTold = (longest = 300): z.ZodType<string, string> =>
  z
    .string()
    .trim()
    .max(longest)
    .transform((told) => told || "Neden yazılmadı");

/** An order something is still to be done for; one that ended is refused. */
const openOrder = (
  papers: Papers,
  type: "purchase_order" | "sales_order",
  id: string
): CommercialDocument => {
  const paper = papers.get(id, type);
  if (paper.status === "cancelled" || paper.status === "closed")
    refuse(
      "WRONG_STATUS",
      paper.status === "closed"
        ? "Bu sipariş kapatıldı. Sürdürmek için yeniden açın."
        : "Bu sipariş iptal edildi."
    );
  return paper;
};

/** The steps every order has, a customer's or a supplier's, from its approval to its end. */
const orderSteps = (
  { clock, documents }: Pick<MfgWorld, "clock" | "documents">,
  {
    get,
    papers,
    moved,
    beforeEnd = () => undefined,
    type,
  }: {
    readonly get: RecordService["get"];
    readonly papers: Papers;
    readonly type: "purchase_order" | "sales_order";
    /** Why an order some of whose goods moved is not cancelled. */
    readonly moved: string;
    /** Refuses the end of an order work still goes on for. */
    readonly beforeEnd?: (order: string) => void;
  }
): Readonly<
  Record<
    | "cancel"
    | "close"
    | "confirm"
    | "discount"
    | "reopen"
    | "setDueDate"
    | "totals"
    | "vat",
    AnyOperationSpec
  >
> => {
  const final = (id: string, message: string): CommercialDocument => {
    const paper = openOrder(papers, type, id);
    if (paper.storedStatus !== "final") refuse("WRONG_STATUS", message);
    return paper;
  };
  return {
    confirm: operation({
      input: inOrder,
      write: true,
      run: ({ order }) => {
        const { number } = papers.approve(openOrder(papers, type, order));
        return { id: order, number };
      },
    }),
    /** The order as its VAT section reads it, with the rate each product's card gives. */
    totals: operation({
      input: inOrder,
      run: ({ order }) => {
        const paper = papers.get(order, type);
        const { otherTaxes, totals, vatCorrections } = paper;
        return {
          draft: { date: paper.date, lines: paper.lines, vatCorrections },
          cardRates: Object.fromEntries(
            papers
              .linesOf(paper)
              .map(({ head }) => [head.variantId, head.vatRate])
          ),
          subtotal: totals.subtotal,
          discount: totals.documentDiscount,
          discountRate:
            paper.documentDiscountInput !== null &&
            "rate" in paper.documentDiscountInput
              ? paper.documentDiscountInput.rate
              : null,
          vat: totals.vatTotal,
          withholding: totals.withholdingTotal,
          payable: totals.payable,
          otherTaxes,
        };
      },
    }),
    vat: operation({
      input: vatInput,
      undo: "Siparişin KDV'si",
      run: ({ lines, order, vatCorrections }) => {
        const paper = openOrder(papers, type, order);
        if (paper.storedStatus === "final")
          refuse("WRONG_STATUS", "Onaylanan siparişin KDV'si değişmez.");
        const chosen = new Map(lines.map((line) => [line.line, line]));
        documents.updateDraft(order, paper.version, {
          lines: paper.lines.map((line) => {
            const said = chosen.get(line.id);
            return said === undefined
              ? line
              : {
                  ...line,
                  vatRate: said.vatRate,
                  exemptionCode: said.vatRate === 0 ? said.exemptionCode : null,
                  withholding: said.withholding,
                };
          }) as unknown as readonly LineInput[],
          vatCorrections: vatCorrections as never,
        });
        return get(order);
      },
    }),
    discount: operation({
      input: discountInput,
      undo: "Siparişin iskontosu",
      run: ({ discount, order }) => {
        const paper = openOrder(papers, type, order);
        const { documentDiscount, subtotal } = paper.totals;
        const whole = subtotal + documentDiscount;
        if (
          discount !== null &&
          "amount" in discount &&
          discount.amount > whole
        )
          refuse(
            "INVALID",
            `İskonto siparişin tutarını (${formatMoney(whole as Kurus)}) aşamaz.`,
            { field: "discount" }
          );
        // An approved order is bargained over too: it keeps its number, and its next paper says it.
        if (paper.storedStatus === "final")
          documents.setDocumentDiscount(
            order,
            discount as DocumentDiscount | null
          );
        else
          documents.updateDraft(order, paper.version, {
            documentDiscount: discount as DocumentDiscount | null,
          });
        return get(order);
      },
    }),
    setDueDate: operation({
      input: inOrder.extend({ dueOn: IN.day }),
      undo: "Termin değişikliği",
      run: ({ dueOn, order }) => {
        const { date } = final(
          order,
          "Taslak siparişin tarihi formundan değişir."
        );
        if (dueOn < date)
          refuse("INVALID", "Bu tarih sipariş tarihinden önce olamaz.", {
            field: "dueOn",
          });
        documents.recordDeliveryDate(order, dueOn);
        return get(order);
      },
    }),
    cancel: operation({
      input: inOrder.extend({ reason: whyIfTold() }),
      write: true,
      run: ({ order, reason }) => {
        const paper = final(order, "Taslak iptal edilmez, silinir.");
        beforeEnd(order);
        const left = papers.remaining(paper);
        if (paper.lines.some(({ id, quantity }) => left.get(id) !== quantity))
          refuse("WRONG_STATUS", moved);
        documents.cancel(order, { reason, date: clock.today() });
        return get(order);
      },
    }),
    close: operation({
      input: inOrder.extend({ reason: whyIfTold() }),
      write: true,
      run: ({ order, reason }) => {
        final(order, "Taslak kapatılmaz, silinir.");
        beforeEnd(order);
        documents.close(order, reason);
        return get(order);
      },
    }),
    reopen: operation({
      input: inOrder,
      write: true,
      run: ({ order }) => {
        if (papers.get(order, type).status !== "closed")
          refuse("WRONG_STATUS", "Yalnız kapatılan sipariş yeniden açılır.");
        documents.reopen(order);
        return get(order);
      },
    }),
  };
};

export { inOrder, openOrder, orderForm, orderSteps, why, whyIfTold };
