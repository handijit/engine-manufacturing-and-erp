import type { RecordService, RecordServiceRow } from "@handijitcom/engine-kit";
import { fieldOf, operation } from "@handijitcom/engine-kit/sqlite";
import type { AnyOperationSpec } from "@handijitcom/engine-kit/sqlite";
import type { CommercialDocument } from "@handijitcom/domain-commercial-document";
import { z } from "zod";

import { IN, refuse } from "./kit";
import type { Papers } from "./papers";
import type { MfgWorld, ProductHead } from "./world";

type LineValue = {
  readonly product: string;
  readonly quantity: number;
  readonly unit_price?: number | null;
  readonly vat_rate?: number | null;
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
        lines: rows.map(
          ({ product, quantity, unit_price: unitPrice, vat_rate: vatRate }) => {
            const head =
              heads.get(product) ?? refuse("NOT_FOUND", "Ürün bulunamadı.");
            return papers.line({
              head,
              quantity,
              unitPrice: unitPrice ?? priceOf(head),
              vatRate: vatRate ?? null,
              source: null,
            });
          }
        ),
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
const why = z.string().trim().min(1, "Nedenini yazın.").max(300);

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
    "cancel" | "close" | "confirm" | "reopen" | "setDueDate",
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
      input: inOrder.extend({ reason: why }),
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
      input: inOrder.extend({ reason: why }),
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

export { inOrder, openOrder, orderForm, orderSteps, why };
