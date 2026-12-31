import { seriesRecordService } from "@handijitcom/domain-commercial-document/sqlite";
import {
  CUSTOMER_ORDER,
  CUSTOMER_ORDER_STATUS_OPTIONS,
  labelOf,
  NUMBERED_PAPERS,
  PAPER_SERIES,
  SHIPMENT,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { RecordService } from "@handijitcom/engine-kit";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Goods } from "../goods";
import { IN, refuse, stepsOnly } from "../kit";
import type { LotRules } from "../lots";
import type { Packages } from "../packages";
import {
  inOrder,
  openOrder,
  orderForm,
  orderSteps,
  whyIfTold,
} from "../order-form";
import {
  MOVED_RATE,
  PAPER_SOURCE,
  PAPER_SQL,
  paperView,
  rateOf,
} from "../papers";
import type { Papers } from "../papers";
import { POSTED } from "../production/orders";
import type { OrderSteps } from "../production/steps";
import type { Production } from "../production/orders";
import { productRef } from "../recipes";
import { hit } from "../world";
import type { MfgWorld } from "../world";

const inShipment = z.object({ shipment: IN.id });

/** What an order's work orders brought into the stock, by the order's line (`x`). */
const MADE = `(SELECT IFNULL(SUM(m.quantity), 0) FROM mfg_work_order w CROSS JOIN ${POSTED}
    WHERE w.order_line_id = x.id AND w.deleted_at IS NULL
      AND g.work_order_id = w.id AND g.kind = 'output' AND g.reversed_at IS NULL)`;
/** Of the lines that are made for the order; null while it has none: it is met from the stock. */
const MADE_RATE = `(SELECT CAST(10000.0 * SUM(MIN(x.quantity, ${MADE}))
    / NULLIF(SUM(x.quantity), 0) AS INTEGER) FROM ${PAPER_SQL.lines}
    AND EXISTS (SELECT 1 FROM mfg_work_order w WHERE w.order_line_id = x.id
      AND w.status <> 'cancelled' AND w.deleted_at IS NULL))`;

type OrdersParts = {
  readonly goods: Goods;
  readonly lots: LotRules;
  readonly packages: Packages;
  readonly papers: Papers;
  readonly production: Production;
  readonly making: OrderSteps;
};

/** `orders`: what customers want, how far each is, and what was sent to them. */
const ordersModule = (
  world: MfgWorld,
  { goods, lots, making, packages, papers, production }: OrdersParts
): OperationTable => {
  const { clock, documents, headsOf, operations, read, recipes, registry } =
    world;
  const { stock } = world;

  // --- Sipariş ----------------------------------------------------------------------------
  /** Worked out from the lines, the work orders and what is there to ship. */
  const status = (): string => `CASE
      WHEN ${PAPER_SQL.isCancelled} THEN 'cancelled'
      WHEN ${PAPER_SQL.isDraft} THEN 'draft'
      WHEN NOT ${PAPER_SQL.isLeft} THEN 'shipped'
      WHEN ${PAPER_SQL.isClosed} THEN 'closed'
      WHEN EXISTS (SELECT 1 FROM mfg_work_order w WHERE w.order_document_id = t.id
        AND w.status IN ('released', 'in_progress') AND w.deleted_at IS NULL) THEN 'in_production'
      WHEN EXISTS (SELECT 1 FROM ${PAPER_SQL.lines}
        AND ${PAPER_SQL.left} > ${goods.usableSql("x.item_id")}) THEN 'open'
      ELSE 'ready' END`;
  const isLate = (): string =>
    `${PAPER_SQL.dueOn} < '${clock.today()}' AND NOT ${PAPER_SQL.isCancelled}
      AND NOT ${PAPER_SQL.isClosed} AND ${PAPER_SQL.isLeft}`;
  const view = paperView(world, {
    type: "sales_order",
    select: `${PAPER_SQL.dueOn} AS due_on, t.channel_order_no AS customer_ref,
      ${PAPER_SQL.discount}, ${MADE_RATE} AS made_rate, ${MOVED_RATE} AS shipped_rate`,
    status,
    late: isLate,
    read: ({ id }) => ({
      lines: papers
        .linesOf(papers.get(id, "sales_order"))
        .map(({ head, line }) => ({
          product: head.productId,
          quantity: line.quantity,
          unit_price: line.unitPrice,
        })),
    }),
    sorts: { due_on: PAPER_SQL.dueOn },
  });
  const service: RecordService = {
    ...view,
    ...orderForm(world, {
      get: view.get,
      papers,
      type: "sales_order",
      reference: "customer_ref",
      priceOf: ({ salePrice }) => salePrice,
    }),
  };
  registry.sources.push({
    module: "orders",
    find: (search, limit) =>
      view
        .list({
          search,
          filters: {},
          sort: { field: "number", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map(({ contact_name: name, id, number, status: state }) =>
          hit(
            "customer_order",
            id,
            `${(number ?? "Sipariş taslağı") as string} · ${name as string}`,
            labelOf(CUSTOMER_ORDER_STATUS_OPTIONS, state as string)
          )
        ),
  });

  type OrderWork = {
    readonly id: string;
    readonly code: string;
    readonly status: string;
    readonly line: string;
    readonly planned: number;
    readonly made: number;
    readonly operation: string | null;
  };
  const workOf = (id: string): readonly OrderWork[] =>
    read.all<OrderWork>(
      `SELECT w.id, w.code, w.status, w.order_line_id AS line, w.planned_qty AS planned,
          (SELECT IFNULL(SUM(m.quantity), 0) FROM ${POSTED}
            WHERE g.work_order_id = w.id AND g.kind = 'output' AND g.reversed_at IS NULL) AS made,
          (SELECT o.name FROM mfg_wo_operation o WHERE o.work_order_id = w.id AND o.deleted_at IS NULL
            AND o.status <> 'done' ORDER BY o.seq LIMIT 1) AS operation
        FROM mfg_work_order w WHERE w.order_document_id = ? AND w.deleted_at IS NULL
        ORDER BY w.code`,
      id
    );
  const isLive = ({ status: state }: Pick<OrderWork, "status">): boolean =>
    state !== "closed" && state !== "cancelled";
  /**
   * What each line still needs made: what is left to send, less what its running orders will bring
   * and what is free in stock. An order that is over brings nothing more, however short it fell.
   */
  const needsOf = (paper: Parameters<typeof papers.linesOf>[0]) => {
    const work = workOf(paper.id).filter(isLive);
    const left = papers.remaining(paper);
    const rows = papers.linesOf(paper);
    const free = new Map(goods.usable(rows.map(({ head }) => head.variantId)));
    return rows.map(({ head, line }) => {
      const coming = work
        .filter((each) => each.line === line.id)
        .reduce((sum, each) => sum + each.planned - each.made, 0);
      const still = Math.max(
        0,
        (left.get(line.id) as number) - Math.max(0, coming)
      );
      // Two lines of one product do not count the same goods twice.
      const there = Math.min(still, free.get(head.variantId) ?? 0);
      free.set(head.variantId, (free.get(head.variantId) ?? 0) - there);
      return { head, line, toMake: still - there };
    });
  };
  const steps = orderSteps(world, {
    get: view.get,
    papers,
    type: "sales_order",
    moved:
      "Siparişten sevk yapılmış. Kalanı gönderilmeyecekse siparişi kapatın.",
    beforeEnd: (id) => {
      const live = workOf(id).filter(isLive);
      if (live.length > 0)
        refuse(
          "WRONG_STATUS",
          `Siparişin süren üretim emri var: ${live.map(({ code }) => code).join(", ")}. Önce onu iptal edin ya da silin.`
        );
    },
  });

  // --- Sevk -------------------------------------------------------------------------------
  const shipments = paperView(world, {
    type: "sales_dispatch",
    select: `${PAPER_SQL.dispatchNo} AS dispatch_no, json_extract(t.shipment_json, '$.plate') AS plate,
      json_extract(t.shipment_json, '$.driverName') AS driver,
      (SELECT COUNT(*) FROM mfg_package k WHERE k.shipment_document_id = t.id AND k.deleted_at IS NULL) AS package_count`,
    isOfOrder: true,
    status: `CASE WHEN ${PAPER_SQL.isCancelled} THEN 'cancelled' ELSE 'posted' END`,
  });

  return {
    ...world.record(
      PAPER_SERIES as never,
      seriesRecordService(documents, {
        types: NUMBERED_PAPERS.map(({ value }) => value),
      }) as never
    ),
    ...world.record(CUSTOMER_ORDER as never, service),
    ...world.record(
      SHIPMENT as never,
      stepsOnly(shipments, "Sevk, Sevk et ile yazılır; yanlışsa iptal edilir.")
    ),
    ...operationTable(operations, "orders", {
      "orders.order.confirm": steps.confirm,
      "orders.order.setDueDate": steps.setDueDate,
      "orders.order.cancel": steps.cancel,
      "orders.order.close": steps.close,
      "orders.order.reopen": steps.reopen,
      "orders.order.totals": steps.totals,
      "orders.order.vat": steps.vat,
      "orders.order.discount": steps.discount,
      "orders.order.createWorkOrders": operation({
        input: inOrder.extend({
          /** The order's lines to be made; default all of them. */
          lines: z.array(IN.id).min(1).max(500).optional(),
          /** Starts them at once; default they wait as drafts. */
          isToStart: z.boolean().default(false),
        }),
        write: true,
        run: ({ isToStart, lines: wanted, order: id }) => {
          const paper = papers.approve(openOrder(papers, "sales_order", id));
          const made: { id: string; code: string }[] = [];
          const withoutRecipe: string[] = [];
          for (const { head, line, toMake } of needsOf(paper)) {
            if (toMake === 0 || wanted?.includes(line.id) === false) continue;
            if (recipes.forItem(productRef(head.productId)) === null) {
              withoutRecipe.push(head.name);
              continue;
            }
            const order = production.plan({
              product: head.productId,
              quantity: toMake,
              dueOn: paper.deliveryDate,
              document: id,
              line: line.id,
            });
            made.push({ id: order, code: production.order(order).code });
          }
          if (made.length === 0)
            refuse(
              "INVALID",
              withoutRecipe.length > 0
                ? `Yürürlükte reçetesi olmayan ürün var: ${[...new Set(withoutRecipe)].join(", ")}. Önce reçetesini yazın.`
                : "Üretilecek miktar yok: kalanın hepsi stokta ya da emri açılmış."
            );
          return {
            orders: made,
            withoutRecipe: [...new Set(withoutRecipe)],
            warnings: isToStart
              ? [...new Set(made.flatMap((each) => making.start(each.id)))]
              : [],
          };
        },
      }),
      "orders.progress": operation({
        input: inOrder,
        run: ({ order: id }) => {
          const paper = papers.get(id, "sales_order");
          const rows = needsOf(paper);
          const left = papers.remaining(paper);
          const work = workOf(id);
          const usable = goods.usable(rows.map(({ head }) => head.variantId));
          return rows.map(({ head, line, toMake }) => {
            const its = work.filter((each) => each.line === line.id);
            const live = its.filter(
              ({ status: state }) => state !== "cancelled"
            );
            const made = live.reduce((sum, each) => sum + each.made, 0);
            const waiting = left.get(line.id) as number;
            return {
              line: line.id,
              product: head.productId,
              code: head.code,
              name: head.name,
              unit: head.unit,
              ordered: line.quantity,
              unitPrice: line.unitPrice,
              amount: line.grossAmount - line.lineDiscount,
              planned: live.reduce((sum, each) => sum + each.planned, 0),
              made,
              madeRate: live.length === 0 ? null : rateOf(made, line.quantity),
              // Only an order nothing left for is cancelled.
              shipped:
                paper.status === "cancelled" ? 0 : line.quantity - waiting,
              left: waiting,
              inStock: usable.get(head.variantId) ?? 0,
              toMake,
              workOrders: its,
            };
          });
        },
      }),
      "orders.shipment.detail": operation({
        input: inShipment,
        run: ({ shipment }) => ({
          lines: papers
            .linesOf(papers.get(shipment, "sales_dispatch"))
            .map(({ head, line }) => ({
              id: line.id,
              product: head.productId,
              code: head.code,
              name: head.name,
              unit: head.unit,
              quantity: line.quantity,
              lotNo: line.lotCode,
            })),
          packages: packages.of(shipment),
        }),
      }),
      "orders.shipment.post": operation({
        input: z.object({
          contact: IN.id,
          order: IN.id.nullable().default(null),
          date: IN.day,
          plate: z.string().trim().max(20).default(""),
          driver: z.string().trim().max(120).default(""),
          dispatchNo: z.string().trim().max(40).default(""),
          note: IN.note,
          /** Why goods past their "tavsiye edilen tüketim tarihi" are sent all the same. */
          reason: IN.note,
          lines: z
            .array(
              z.object({
                product: IN.id,
                quantity: IN.quantity,
                lot: IN.id.nullable().default(null),
                warehouse: IN.id.nullable().default(null),
              })
            )
            .max(500)
            .default([]),
          packages: z.array(IN.id).max(500).default([]),
        }),
        write: true,
        run: (input) => {
          const boxes = packages.toShip(input.packages);
          const asked = [
            ...input.lines,
            ...boxes.lines.map((line) => ({ ...line, warehouse: null })),
          ];
          if (asked.length === 0)
            refuse("INVALID", "Sevk edilecek ürünü ya da koliyi seçin.", {
              field: "lines",
            });
          const heads = headsOf(asked.map(({ product }) => product));
          const found = papers.orderFor(
            input.order,
            "sales_order",
            input.contact
          );
          const order = found === null ? null : papers.approve(found);
          const lines = papers.chain(
            order,
            asked.map(({ lot, product, quantity, warehouse }) => {
              const head =
                heads.get(product) ?? refuse("NOT_FOUND", "Ürün bulunamadı.");
              return {
                head,
                quantity,
                lot,
                warehouse,
                lotNo:
                  lot === null
                    ? null
                    : lots.check({ head, lot, reason: input.reason }).lotNo,
              };
            })
          );
          const paper = papers.approve(
            papers.draft("sales_dispatch", {
              contact: input.contact,
              date: input.date,
              note: [input.note, input.reason].filter(Boolean).join("\n"),
              plate: input.plate || null,
              driver: input.driver || null,
              lines: lines.map(papers.line),
            })
          );
          const { movements, warnings } = goods.leave(
            lines.map((line, index) => ({
              ...line,
              kind: "issue",
              line: paper.lines[index]?.id as string,
            }))
          );
          stock.post(
            { type: PAPER_SOURCE, id: paper.id },
            movements.map((each) => ({ ...each, date: input.date }))
          );
          boxes.ship(paper.id);
          if (input.dispatchNo !== "")
            documents.recordDispatchNumber(paper.id, input.dispatchNo);
          papers.issue(paper);
          return { id: paper.id, number: paper.number, warnings };
        },
      }),
      "orders.shipment.setDispatchNo": operation({
        input: inShipment.extend({ dispatchNo: z.string().trim().max(40) }),
        undo: "İrsaliye no",
        run: ({ dispatchNo, shipment }) => {
          papers.get(shipment, "sales_dispatch");
          documents.recordDispatchNumber(shipment, dispatchNo || null);
          return shipments.get(shipment);
        },
      }),
      "orders.shipment.cancel": operation({
        input: inShipment.extend({ reason: whyIfTold() }),
        write: true,
        run: ({ reason, shipment }) => {
          papers.cancel(papers.get(shipment, "sales_dispatch"), reason);
          packages.takeBack(shipment);
          return shipments.get(shipment);
        },
      }),
    }),
  };
};

export { ordersModule };
