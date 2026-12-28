import { PURCHASE_ORDER } from "@handijitcom/engine-manufacturing-and-erp";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import type { Goods } from "../goods";
import { inOrder, orderForm, orderSteps } from "../order-form";
import { MOVED_RATE, PAPER_SQL, paperView, rateOf } from "../papers";
import type { Papers } from "../papers";
import type { OrderRow, Production } from "../production/orders";
import { productRef } from "../recipes";
import type { MfgWorld } from "../world";

const HAS_COME = `EXISTS (SELECT 1 FROM ${PAPER_SQL.lines} AND IFNULL(g.delivered_quantity, 0) > 0)`;
const STATUS = `CASE
    WHEN ${PAPER_SQL.isCancelled} THEN 'cancelled'
    WHEN ${PAPER_SQL.isDraft} THEN 'draft'
    WHEN NOT ${PAPER_SQL.isLeft} THEN 'received'
    WHEN ${PAPER_SQL.isClosed} THEN 'closed'
    WHEN ${HAS_COME} THEN 'partly' ELSE 'waiting' END`;

type PurchasingParts = {
  readonly goods: Goods;
  readonly papers: Papers;
  readonly production: Production;
};

/** `purchasing`: what is short, and the orders given for it. */
const purchasingModule = (
  world: MfgWorld,
  { goods, papers, production }: PurchasingParts
): OperationTable => {
  const { clock, headsOf, operations, place, read, recipes, store } = world;

  const view = paperView(world, {
    type: "purchase_order",
    select: `${PAPER_SQL.dueOn} AS due_on, ${PAPER_SQL.discount}, ${MOVED_RATE} AS received_rate`,
    status: STATUS,
    late: () =>
      `IFNULL(${PAPER_SQL.dueOn} < '${clock.today()}', 0) AND NOT ${PAPER_SQL.isCancelled}
        AND NOT ${PAPER_SQL.isClosed} AND ${PAPER_SQL.isLeft}`,
    read: ({ id }) => ({
      lines: papers
        .linesOf(papers.get(id, "purchase_order"))
        .map(({ head, line }) => ({
          product: head.productId,
          quantity: line.quantity,
          unit_price: line.unitPrice,
        })),
    }),
    sorts: { due_on: PAPER_SQL.dueOn },
  });
  const steps = orderSteps(world, {
    get: view.get,
    papers,
    type: "purchase_order",
    moved: "Bu siparişten mal gelmiş. Kalanı gelmeyecekse siparişi kapatın.",
  });

  /** What the open work orders still take of each product. */
  const wanted = (): ReadonlyMap<string, number> => {
    const open = store<OrderRow>("work_order").list({
      where: "status IN ('draft', 'released', 'in_progress')",
    });
    const sums = new Map<string, number>();
    for (const needs of production.needsOf(open).values())
      for (const { head, issued, required } of needs)
        sums.set(
          head.productId,
          (sums.get(head.productId) ?? 0) + Math.max(0, required - issued)
        );
    return sums;
  };
  /** Quantities by product, from a query that answers `product` and `quantity`. */
  const sumsOf = (sql: string, ...params: string[]): Map<string, number> =>
    new Map(
      read
        .all<{ product: string; quantity: number }>(sql, ...params)
        .map(({ product, quantity }) => [product, quantity])
    );
  const onTheWay = (): Map<string, number> =>
    sumsOf(
      `SELECT v.product_id AS product, SUM(${PAPER_SQL.left}) AS quantity
        FROM commercialdocument_document t JOIN commercialdocument_line x ON x.document_id = t.id AND x.deleted_at IS NULL
        LEFT JOIN commercialdocument_line_progress g ON g.line_id = x.id
        JOIN product_variant v ON v.id = x.item_id
        WHERE t.type = 'purchase_order' AND t.deleted_at IS NULL AND NOT ${PAPER_SQL.isCancelled}
          AND NOT ${PAPER_SQL.isClosed} GROUP BY v.product_id`
    );
  /** Goods that came and wait for their control: they are not ordered again. */
  const inQuarantine = (): Map<string, number> =>
    sumsOf(
      `SELECT l.product_id AS product, SUM(b.quantity) AS quantity FROM stock_balance b
        JOIN stock_lot l ON l.id = b.lot_key AND l.status = 'quarantine'
        JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual' GROUP BY l.product_id`
    );
  const criticals = (): Map<string, number> =>
    sumsOf(
      `SELECT v.product_id AS product, s.min_qty AS quantity FROM stock_item_policy s
        JOIN product_variant v ON v.id = s.variant_id AND v.deleted_at IS NULL
        JOIN product_product p ON p.id = v.product_id AND p.deleted_at IS NULL AND p.status = 'active'
        WHERE s.warehouse_id = ? AND s.min_qty > 0 AND s.deleted_at IS NULL`,
      place("raw")
    );
  /** The firm each product was last ordered or received from. */
  const lastSuppliers = (): ReadonlyMap<
    string,
    { readonly supplier: string; readonly supplierName: string }
  > =>
    new Map(
      read
        .all<{ product: string; supplier: string; supplierName: string }>(
          `SELECT v.product_id AS product, c.id AS supplier, c.name AS supplierName, MAX(t.date || t.created_at) AS last
            FROM commercialdocument_document t JOIN commercialdocument_line x ON x.document_id = t.id AND x.deleted_at IS NULL
            JOIN product_variant v ON v.id = x.item_id JOIN party_account a ON a.id = t.account_id
            JOIN party_contact c ON c.id = a.contact_id AND c.deleted_at IS NULL
            WHERE t.type IN ('purchase_order', 'purchase_dispatch') AND t.deleted_at IS NULL
            GROUP BY v.product_id`
        )
        .map(({ product, supplier, supplierName }) => [
          product,
          { supplier, supplierName },
        ])
    );

  return {
    ...world.record(PURCHASE_ORDER as never, {
      ...view,
      ...orderForm(world, {
        get: view.get,
        papers,
        type: "purchase_order",
        priceOf: ({ purchasePrice }) => purchasePrice,
      }),
    }),
    ...operationTable(operations, "purchasing", {
      "purchasing.order.confirm": steps.confirm,
      "purchasing.order.setDueDate": steps.setDueDate,
      "purchasing.order.cancel": steps.cancel,
      "purchasing.order.close": steps.close,
      "purchasing.order.reopen": steps.reopen,
      "purchasing.order.totals": steps.totals,
      "purchasing.order.vat": steps.vat,
      "purchasing.order.discount": steps.discount,
      "purchasing.order.detail": operation({
        input: inOrder,
        run: ({ order }) => {
          const paper = papers.get(order, "purchase_order");
          const left = papers.remaining(paper);
          return papers.linesOf(paper).map(({ head, line }) => {
            const waiting = left.get(line.id) as number;
            // Only an order nothing came of is cancelled.
            const received =
              paper.status === "cancelled" ? 0 : line.quantity - waiting;
            return {
              line: line.id,
              product: head.productId,
              code: head.code,
              name: head.name,
              unit: head.unit,
              isLotTracked: head.isLotTracked,
              expiryKind: head.expiryKind,
              ordered: line.quantity,
              received,
              receivedRate: rateOf(received, line.quantity),
              left: waiting,
              unitPrice: line.unitPrice,
              amount: line.grossAmount - line.lineDiscount,
            };
          });
        },
      }),
      "purchasing.needs": operation({
        input: IN.noInput,
        run: () => {
          const needed = wanted();
          const critical = criticals();
          const heads = headsOf([
            ...new Set([...needed.keys(), ...critical.keys()]),
          ]);
          const usable = goods.usable(
            [...heads.values()].map(({ variantId }) => variantId)
          );
          const coming = onTheWay();
          const held = inQuarantine();
          const suppliers = lastSuppliers();
          return [...heads.values()]
            .map((head) => {
              const id = head.productId;
              const row = {
                product: id,
                code: head.code,
                name: head.name,
                unit: head.unit,
                forOrders: needed.get(id) ?? 0,
                critical: critical.get(id) ?? 0,
                inStock: usable.get(head.variantId) ?? 0,
                inQuarantine: held.get(id) ?? 0,
                onTheWay: coming.get(id) ?? 0,
                unitPrice: head.purchasePrice,
                supplier: suppliers.get(id)?.supplier ?? null,
                supplierName: suppliers.get(id)?.supplierName ?? null,
              };
              return {
                ...row,
                toOrder:
                  row.forOrders +
                  row.critical -
                  row.inStock -
                  row.inQuarantine -
                  row.onTheWay,
              };
            })
            .filter(
              ({ product, toOrder }) =>
                toOrder > 0 && recipes.forItem(productRef(product)) === null
            )
            .sort((a, b) => a.name.localeCompare(b.name, "tr"));
        },
      }),
      "purchasing.createOrders": operation({
        input: z.object({
          dueOn: IN.day.nullable().default(null),
          lines: z
            .array(
              z.object({
                product: IN.id,
                quantity: IN.quantity,
                supplier: z.string().min(1, "Tedarikçisini seçin.").max(200),
              })
            )
            .min(1, "Sipariş edilecek ürünü seçin.")
            .max(500),
        }),
        undo: "Alış siparişi taslakları",
        run: ({ dueOn, lines }) => {
          const heads = headsOf(lines.map(({ product }) => product));
          const suppliers = [...new Set(lines.map(({ supplier }) => supplier))];
          return suppliers.map((supplier) => {
            const { id } = papers.draft("purchase_order", {
              contact: supplier,
              date: clock.today(),
              dueOn,
              lines: lines
                .filter((line) => line.supplier === supplier)
                .map(({ product, quantity }) => {
                  const head =
                    heads.get(product) ??
                    refuse("NOT_FOUND", "Ürün bulunamadı.");
                  return papers.line({
                    head,
                    quantity,
                    unitPrice: head.purchasePrice,
                    source: null,
                  });
                }),
            });
            return view.get(id);
          });
        },
      }),
    }),
  };
};

export { purchasingModule };
