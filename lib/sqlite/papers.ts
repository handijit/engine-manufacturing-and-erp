import { mulDiv } from "@handijitcom/decimal";
import type { Pct2, Price4, Qty4 } from "@handijitcom/decimal";
import { defineDocumentType } from "@handijitcom/domain-commercial-document";
import type {
  CommercialDocument,
  DocumentLine,
  LineInput,
} from "@handijitcom/domain-commercial-document";
import { COMMERCIAL_DOCUMENT_TABLES } from "@handijitcom/domain-commercial-document/sqlite";
import { unitCodeOf } from "@handijitcom/domain-product";
import {
  NUMBERED_PAPERS,
  OUTPUT,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  columnReader,
  flagClause,
  inClause,
  rangeClause,
  tableView,
  withColumns,
  workText,
} from "@handijitcom/engine-kit/sqlite";

import { said as quantityText } from "./goods";
import { refuse } from "./kit";
import type { MfgWorld, ProductHead } from "./world";

/** Who the movements of a receipt, a shipment or a return name as their source. */
const PAPER_SOURCE = "commercialdocument.document";
const VARIANT = "product.variant";
const HUNDRED_PERCENT = 10_000;

/** Goods sent back to their supplier: the package's own returns are invoices, and post money. */
const SUPPLIER_RETURN = defineDocumentType({
  id: "supplier_return",
  label: "Tedarikçiye iade sevki",
  role: "dispatch",
  direction: "purchase",
  stock: "out",
});

type PaperType =
  | "purchase_dispatch"
  | "purchase_order"
  | "sales_dispatch"
  | "sales_order"
  | "supplier_return";

const SERIES = {
  sales_order: "SIP",
  purchase_order: "SAS",
  sales_dispatch: "SVK",
  purchase_dispatch: "MKB",
  supplier_return: "IAD",
} as const satisfies Readonly<Record<PaperType, string>>;

/** The paper each is handed out on; a customer's order has none. */
const PRINTED_ON = {
  purchase_order: OUTPUT.purchaseOrder,
  sales_dispatch: OUTPUT.deliveryNote,
  purchase_dispatch: OUTPUT.receiptSlip,
  supplier_return: OUTPUT.deliveryNote,
} as const;

/** A line as an operation is given it. */
type AskedLine = {
  readonly head: ProductHead;
  readonly quantity: number;
  /** `Price4` without VAT; default the order's, else the card's. */
  readonly unitPrice?: number | null;
  readonly vatRate?: number | null;
  /** Why the line has no VAT (GİB's code), where its rate is given. */
  readonly exemptionCode?: string | null;
  readonly withholding?: LineInput["withholding"];
  readonly lotNo?: string | null;
};
type Chained<L extends AskedLine> = L & { readonly source: string | null };

type PaperInput = {
  readonly contact: string;
  readonly date: string;
  readonly dueOn?: string | null;
  /** The other side's own number: a customer's order, a supplier's irsaliye. */
  readonly reference?: string | null;
  readonly note?: string | null;
  readonly plate?: string | null;
  readonly driver?: string | null;
  readonly lines: readonly LineInput[];
};

type Papers = {
  /** The number series of the papers, made once for the file. */
  readonly installSeries: () => void;
  readonly get: (id: string, type: PaperType) => CommercialDocument;
  readonly draft: (
    type: PaperType,
    input: PaperInput,
    previous?: { readonly id: string; readonly version: number } | null
  ) => CommercialDocument;
  /** Makes a paper final; one that is so already stays. */
  readonly approve: (paper: CommercialDocument) => CommercialDocument;
  /** Keeps a goods paper as it is handed out; an order to a supplier is kept as it is approved. */
  readonly issue: (paper: CommercialDocument) => void;
  readonly line: (line: Chained<AskedLine>) => LineInput;
  /**
   * The lines of goods that move for an order, each on the order's line it fulfils: what is over
   * what the order still waits for is a line of its own.
   */
  readonly chain: <L extends AskedLine>(
    order: CommercialDocument | null,
    lines: readonly L[]
  ) => Chained<L>[];
  /** What an order still waits for, by its line: nothing once it is cancelled. */
  readonly remaining: (
    order: CommercialDocument
  ) => ReadonlyMap<string, number>;
  /** A paper's lines with the cards of their products. */
  readonly linesOf: (paper: CommercialDocument) => readonly {
    readonly line: DocumentLine;
    readonly head: ProductHead;
  }[];
  /** Cancels goods that moved: the stock goes back; it is refused when they have moved on. */
  readonly cancel: (paper: CommercialDocument, reason: string) => void;
  /** The live order of a contact the goods are for; null when none is named. */
  readonly orderFor: (
    order: string | null,
    type: "purchase_order" | "sales_order",
    contact: string
  ) => CommercialDocument | null;
};

const createPapers = ({
  accountOf,
  clock,
  documents,
  headsOf: cardsOf,
  outputs,
  read,
  stock,
}: Pick<
  MfgWorld,
  "accountOf" | "clock" | "documents" | "headsOf" | "outputs" | "read" | "stock"
>): Papers => {
  const get: Papers["get"] = (id, type) => {
    const paper = documents.get(id);
    return paper === null || paper.type !== type
      ? refuse("NOT_FOUND", "Kayıt bulunamadı.")
      : paper;
  };
  const linesOf: Papers["linesOf"] = ({ lines }) => {
    const products = new Map(
      read
        .all<{ variant: string; product: string }>(
          `SELECT id AS variant, product_id AS product FROM product_variant
            WHERE id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(lines.map(({ item }) => item?.id))
        )
        .map(({ product, variant }) => [variant, product])
    );
    const cards = cardsOf([...products.values()]);
    return lines.map((line) => ({
      line,
      head: cards.get(
        products.get((line.item as { id: string }).id) as string
      ) as ProductHead,
    }));
  };
  const remaining: Papers["remaining"] = (order) =>
    new Map(
      order.status === "cancelled"
        ? order.lines.map(({ id }) => [id, 0])
        : order.storedStatus === "final"
          ? documents
              .remaining(
                order.id,
                order.type === "sales_order"
                  ? "sales_dispatch"
                  : "purchase_dispatch"
              )
              .map(({ lineId, remaining: left }) => [lineId, left as number])
          : order.lines.map(({ id, quantity }) => [id, quantity])
    );
  const issue: Papers["issue"] = ({ id, type }) => {
    outputs.render({
      output: PRINTED_ON[type as keyof typeof PRINTED_ON],
      record: id,
    });
  };
  return {
    installSeries: () => {
      for (const { label, value } of NUMBERED_PAPERS)
        if (documents.series.list({ documentType: value }).length === 0)
          documents.series.create({
            prefix: SERIES[value],
            name: label,
            documentType: value,
            isDefault: true,
          });
    },
    get,
    linesOf,
    remaining,
    cancel: (paper, reason) => {
      if (paper.status === "cancelled")
        refuse("WRONG_STATUS", "Bu kayıt zaten iptal edilmiş.");
      const source = { type: PAPER_SOURCE, id: paper.id };
      if (stock.reversalShortages(source).length > 0)
        refuse(
          "WRONG_STATUS",
          "Gelen malın bir kısmı depodan çıkmış. Önce çıkışını geri alın."
        );
      stock.reverse(source);
      documents.cancel(paper.id, { reason, date: clock.today() });
    },
    draft: (type, input, previous = null) => {
      const isOrder = type === "sales_order" || type === "purchase_order";
      if (
        input.dueOn !== null &&
        input.dueOn !== undefined &&
        input.dueOn < input.date
      )
        refuse("INVALID", "Bu tarih belge tarihinden önce olamaz.", {
          field: "due_on",
        });
      const paper = {
        type,
        date: input.date,
        accountId: accountOf(input.contact),
        deliveryDate: input.dueOn ?? null,
        ...(isOrder
          ? { channelOrderNo: input.reference ?? null }
          : { externalRef: input.reference ?? null }),
        note: input.note ?? null,
        shipment:
          type === "sales_dispatch"
            ? { plate: input.plate ?? null, driverName: input.driver ?? null }
            : null,
        lines: input.lines,
      };
      return previous === null
        ? documents.createDraft(paper)
        : documents.updateDraft(previous.id, previous.version, paper);
    },
    approve: (paper) => {
      if (paper.storedStatus === "final") return paper;
      const final = documents.finalize(paper.id, paper.version);
      if (final.type === "purchase_order") issue(final);
      return final;
    },
    issue,
    line: ({
      exemptionCode,
      head,
      lotNo = null,
      quantity,
      source,
      unitPrice,
      vatRate,
      withholding = null,
    }) => ({
      item: { type: VARIANT, id: head.variantId },
      itemCode: head.code,
      description: head.name,
      quantity: quantity as Qty4,
      unitCode: unitCodeOf(head.unit),
      unitPrice: (unitPrice ?? 0) as Price4,
      vatRate: (vatRate ?? head.vatRate) as Pct2,
      exemptionCode:
        (vatRate ?? head.vatRate) === 0
          ? (exemptionCode ?? head.exemptionCode)
          : null,
      withholding,
      tracksStock: true,
      lotCode: lotNo,
      sourceLineId: source,
    }),
    chain: <L extends AskedLine>(
      order: CommercialDocument | null,
      lines: readonly L[]
    ): Chained<L>[] => {
      if (order === null)
        return lines.map((line) => ({ ...line, source: null }));
      const left = new Map(remaining(order));
      const wantedLines = linesOf(order);
      return lines.flatMap((line) => {
        let rest = line.quantity;
        const parts: Chained<L>[] = [];
        for (const { head, line: wanted } of wantedLines) {
          if (head.productId !== line.head.productId) continue;
          const part = Math.min(rest, left.get(wanted.id) as number);
          if (part === 0) continue;
          left.set(wanted.id, (left.get(wanted.id) as number) - part);
          rest -= part;
          parts.push({
            ...line,
            quantity: part,
            unitPrice: line.unitPrice ?? wanted.unitPrice,
            vatRate: wanted.vatRate,
            exemptionCode: wanted.exemptionCode,
            source: wanted.id,
          });
        }
        return rest === 0
          ? parts
          : [...parts, { ...line, quantity: rest, source: null }];
      });
    },
    orderFor: (id, type, contact) => {
      if (id === null) return null;
      const order = get(id, type);
      if (order.accountId !== accountOf(contact))
        refuse("INVALID", "Sipariş başka bir firmanın.", { field: "order" });
      if (order.status === "cancelled" || order.status === "closed")
        refuse("WRONG_STATUS", "Bu sipariş kapanmış.", { field: "order" });
      return order;
    },
  };
};

const EVENT = (kinds: string): string =>
  `(SELECT e.kind FROM commercialdocument_event e WHERE e.document_id = t.id AND e.kind IN (${kinds})
    ORDER BY e.created_at DESC, e.id DESC LIMIT 1)`;
const LINES = `commercialdocument_line x LEFT JOIN commercialdocument_line_progress g ON g.line_id = x.id
    WHERE x.document_id = t.id AND x.deleted_at IS NULL`;
const LEFT = "MAX(0, x.quantity - IFNULL(g.delivered_quantity, 0))";
/**
 * An amount of a paper: of an approved order whose discount was changed since, the one it comes to
 * now. The row itself stays as it was approved.
 */
const amountSql = (column: string): string =>
  `CASE WHEN t.agreed_discount_json IS NULL THEN t.${column}
    ELSE t.agreed_discount_json -> 'document' ->> '${column}' END`;
/** What a list says of any paper: whether it was cancelled, closed by hand, or is a draft. */
const PAPER_SQL = {
  isCancelled: `${EVENT("'cancelled'")} IS NOT NULL`,
  isClosed: `IFNULL(${EVENT("'closed', 'reopened'")}, '') = 'closed'`,
  isDraft: "t.status <> 'final'",
  /** The day the goods are due: as agreed since, else the order's own. */
  dueOn: "COALESCE(t.agreed_delivery_date, t.delivery_date)",
  /** The lines of a paper with what has moved of each, for a `FROM`. */
  lines: LINES,
  left: LEFT,
  isLeft: `EXISTS (SELECT 1 FROM ${LINES} AND ${LEFT} > 0)`,
  /** The order a shipment or a receipt fulfils. */
  orderNumber: `(SELECT o.number FROM commercialdocument_line x JOIN commercialdocument_line s ON s.id = x.source_line_id
    JOIN commercialdocument_document o ON o.id = s.document_id WHERE x.document_id = t.id AND x.deleted_at IS NULL LIMIT 1)`,
  orderId: `(SELECT s.document_id FROM commercialdocument_line x JOIN commercialdocument_line s ON s.id = x.source_line_id
    WHERE x.document_id = t.id AND x.deleted_at IS NULL LIMIT 1)`,
  discount: `NULLIF(${amountSql("document_discount")}, 0) AS discount, ${amountSql("discount_rate")} AS discount_rate`,
  /** The number of the irsaliye the goods left with, an e-İrsaliye's or a printed form's. */
  dispatchNo: "COALESCE(t.edocument_number, t.form_number)",
} as const;

/** The share of an order that has moved, line by line, in `Pct2`. */
const MOVED_RATE = `(SELECT IFNULL(CAST(10000.0 * SUM(MIN(x.quantity, IFNULL(g.delivered_quantity, 0)))
    / NULLIF(SUM(x.quantity), 0) AS INTEGER), 0) FROM ${PAPER_SQL.lines})`;

/** The goods of a paper, in the order they stand on it. */
const goodsOf = (
  paper: string
): string => `SELECT json_group_array(json_array(x.description, x.quantity, u.symbol) ORDER BY x.position)
    FROM commercialdocument_line x JOIN product_variant v ON v.id = x.item_id
    JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
    WHERE x.document_id = ${paper} AND x.deleted_at IS NULL`;
/** "Masa 40 adet, Sandalye 160 adet +2" */
const goodsText = (goods: string): string | null =>
  workText(
    (JSON.parse(goods) as [string, number, string][]).map(
      ([name, quantity, unit]) => `${name} ${quantityText(quantity, { unit })}`
    )
  ) || null;

type PaperView = {
  readonly type: PaperType;
  /** The columns beside those of every paper. */
  readonly select: string | (() => string);
  readonly status: string | (() => string);
  readonly late?: () => string;
  readonly read?: Parameters<typeof tableView>[1]["read"];
  readonly sorts?: Readonly<Record<string, string>>;
  /** Goods that move for an order: the list is asked for one order's. */
  readonly isOfOrder?: boolean;
};

/** A paper's list and card over the document tables. */
const paperView = (
  { data }: Pick<MfgWorld, "data">,
  { isOfOrder = false, late, read, select, sorts = {}, status, type }: PaperView
): Required<Pick<RecordService, "find" | "get" | "list">> => {
  const said = (part: string | (() => string)): string =>
    typeof part === "string" ? part : part();
  const view = tableView(data, {
    table: COMMERCIAL_DOCUMENT_TABLES.document,
    select:
      () => `t.number, t.date, t.note, a.contact_id AS contact, c.name AS contact_name,
      NULLIF(c.phone_e164, '') AS contact_phone, NULLIF(${amountSql("subtotal")}, 0) AS total,
      (SELECT COUNT(*) FROM commercialdocument_line x WHERE x.document_id = t.id AND x.deleted_at IS NULL) AS line_count,
      (${said(status)}) AS status, ${late === undefined ? "" : `(${late()}) AS is_late,`} ${isOfOrder ? `${PAPER_SQL.orderNumber} AS order_number, ${PAPER_SQL.orderId} AS "order",` : ""}
      ${said(select)}`,
    joins: `JOIN party_account a ON a.id = t.account_id JOIN party_contact c ON c.id = a.contact_id`,
    where: `t.type = '${type}'`,
    booleans: late === undefined ? [] : ["is_late"],
    // A draft has no number yet: the newest of all.
    name: "IFNULL(t.number, 'ZZZ')",
    sorts: {
      number: "IFNULL(t.number, 'ZZZ')",
      contact_name: "c.name_sort",
      date: "t.date",
      ...sorts,
    },
    filters: {
      status: (value) => inClause(`(${said(status)})`, value),
      contact: "a.contact_id",
      date: (value) => rangeClause("t.date", value),
      ...(isOfOrder
        ? { order: (value) => inClause(PAPER_SQL.orderId, value) }
        : {}),
      ...(late === undefined
        ? {}
        : { late: (value) => flagClause(`(${late()})`, value) }),
    },
    ...(read === undefined ? {} : { read }),
  });
  return withColumns(view, {
    columns: ["work"],
    read: columnReader(
      data,
      `SELECT value AS id, (${goodsOf("value")}) AS goods FROM json_each(?1)`,
      ({ goods }) => ({
        work: goodsText(goods as string),
      })
    ),
  });
};

/** A share in `Pct2`, never over the whole. */
const rateOf = (part: number, whole: number): number =>
  Math.min(HUNDRED_PERCENT, mulDiv(part, HUNDRED_PERCENT, whole));

export type { AskedLine, Papers, PaperType };
export {
  goodsOf,
  goodsText,
  createPapers,
  MOVED_RATE,
  PAPER_SOURCE,
  PAPER_SQL,
  paperView,
  rateOf,
  SUPPLIER_RETURN,
};
