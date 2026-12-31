import type { Price4, Qty4 } from "@handijitcom/decimal";
import type { WarehouseId } from "@handijitcom/domain-stock";
import { labelOf } from "@handijitcom/engine-manufacturing-and-erp";
import {
  WORK_ORDER,
  WORK_ORDER_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  flagClause,
  operation,
  operationTable,
  rangeClause,
  tableRecord,
} from "@handijitcom/engine-kit/sqlite";
import type { Clause, OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Costing } from "../costing";
import type { Goods } from "../goods";
import { said } from "../goods";
import { IN, refuse } from "../kit";
import { heldOf } from "../lots";
import type { LotRules } from "../lots";
import { whyIfTold } from "../order-form";
import type { OrderCost } from "../production/costs";
import { STANDS } from "../production/events";
import type { OrderFlow } from "../production/flow";
import type { OrderSteps } from "../production/steps";
import { POSTED, POSTING_SOURCE } from "../production/orders";
import type {
  Need,
  OperationRow,
  OrderRow,
  PostingRow,
  Production,
} from "../production/orders";
import { MFG_TABLE } from "../schema";
import { hit } from "../world";
import { ORDER_SOURCE } from "../quality";
import type { Quality } from "../quality";
import type { MfgWorld, StoredRow } from "../world";

const WAITING_FOR = "('draft', 'released', 'in_progress')";
const inOrder = z.object({ order: IN.id });
const reason = z.string().trim().min(1, "Nedenini yazın.").max(300);

const LAST_GOOD = `(SELECT IFNULL(x.good_qty, 0) FROM mfg_wo_operation o
    LEFT JOIN mfg_operation_total x ON x.operation_id = o.id
    WHERE o.work_order_id = t.id AND o.deleted_at IS NULL ORDER BY o.seq DESC LIMIT 1)`;
const RECEIVED = `(SELECT IFNULL(SUM(m.quantity), 0) FROM ${POSTED}
    WHERE g.work_order_id = t.id AND g.kind = 'output' AND g.reversed_at IS NULL)`;

/** Whether an operation (`o`) stands still now: the last thing its clock was told. */
const IS_DOWN = `(SELECT g.event FROM mfg_operation_log g WHERE g.operation_id = o.id
    AND g.event NOT IN ('good', 'scrap') AND ${STANDS}
    ORDER BY g.at DESC, g.id DESC LIMIT 1) IS 'down_start'`;

type WorkOrderParts = {
  readonly costing: Costing;
  readonly flow: OrderFlow;
  readonly goods: Goods;
  readonly orderCost: (order: OrderRow) => OrderCost;
  readonly lots: LotRules;
  readonly production: Production;
  readonly quality: Quality;
  readonly steps: OrderSteps;
};

/** `workorders`: an order from its draft to its close, with what it took and gave. */
const workordersModule = (
  world: MfgWorld,
  {
    costing,
    flow,
    goods,
    lots,
    orderCost,
    production,
    quality,
    steps,
  }: WorkOrderParts
): OperationTable => {
  const { clock, data, headOf, headsOf, homeOf, nextCode, operations, read } =
    world;
  const { recipes, registry, stock, store } = world;
  const orders = store<OrderRow>("work_order");
  const materials = store("wo_material");
  const operationRows = store<OperationRow>("wo_operation");
  const postings = store<PostingRow>("posting");

  /** The open orders one of whose materials is not there. */
  const shortOrders = (): string => {
    const open = orders.list({ where: `status IN ${WAITING_FOR}` });
    const short = [...production.needsOf(open)]
      .filter(([, needs]) => needs.some(({ missing }) => missing > 0))
      .map(([id]) => id);
    return JSON.stringify(short);
  };
  const isLate = (): string =>
    `(t.due_on < '${clock.today()}' AND t.status IN ${WAITING_FOR})`;
  const shortClause = (value: unknown): Clause =>
    flagClause(
      `(t.id IN (SELECT value FROM json_each('${shortOrders()}')))`,
      value
    );
  const table = tableRecord(data, {
    table: MFG_TABLE.work_order,
    select:
      () => `t.code, t.product_id AS product, p.name AS product_name, u.symbol AS unit, t.planned_qty, t.due_on,
      t.priority, t.output_warehouse_id AS warehouse, NULLIF(t.note, '') AS note, t.status,
      IFNULL(${LAST_GOOD}, ${RECEIVED}) AS good_qty,
      (SELECT IFNULL(SUM(x.scrap_qty), 0) FROM mfg_wo_operation o
        JOIN mfg_operation_total x ON x.operation_id = o.id
        WHERE o.work_order_id = t.id AND o.deleted_at IS NULL)
        + (SELECT IFNULL(SUM(g.scrap_qty), 0) FROM mfg_posting g
          WHERE g.work_order_id = t.id AND g.reversed_at IS NULL) AS scrap_qty,
      r.revision, d.number AS order_number, c.name AS contact_name, t.order_document_id AS customer_order, l.lot_no, t.output_lot_id AS lot,
      (SELECT o.workcenter_id FROM mfg_wo_operation o WHERE o.work_order_id = t.id
        AND o.deleted_at IS NULL AND o.status <> 'done' ORDER BY o.seq LIMIT 1) AS workcenter,
      NULLIF(t.release_note, '') AS release_note, t.released_at, t.closed_at, ${isLate()} AS is_late,
      t.bom_revision_id AS recipe`,
    joins: `JOIN product_product p ON p.id = t.product_id
      JOIN product_unit u ON u.id = p.base_unit_id JOIN manufacturing_recipe r ON r.id = t.bom_revision_id
      LEFT JOIN commercialdocument_document d ON d.id = t.order_document_id
      LEFT JOIN party_account a ON a.id = d.account_id LEFT JOIN party_contact c ON c.id = a.contact_id
      LEFT JOIN stock_lot l ON l.id = t.output_lot_id`,
    booleans: ["is_late"],
    search: "(t.search || ' ' || p.search)",
    name: "t.code",
    sorts: {
      code: "t.code",
      product_name: "p.name_sort",
      due_on: "t.due_on",
    },
    filters: {
      status: "t.status",
      product: "t.product_id",
      workcenter: (value) => ({
        sql: `t.status IN ${WAITING_FOR} AND EXISTS (SELECT 1 FROM mfg_wo_operation o
          WHERE o.work_order_id = t.id AND o.deleted_at IS NULL AND o.status <> 'done'
            AND o.workcenter_id IN (SELECT value FROM json_each(?)))`,
        params: [JSON.stringify([value].flat())],
      }),
      due: (value) => rangeClause("t.due_on", value),
      late: (value) => flagClause(isLate(), value),
      short: shortClause,
    },
    write: ({ previous, value }) => {
      const product = value("product") as string;
      const planned = value("planned_qty") as number;
      const free = {
        due_on: value("due_on") ?? null,
        priority: value("priority") ?? 0,
        output_warehouse_id: value("warehouse") ?? null,
        note: value("note") ?? "",
      };
      if (previous !== null && previous["status"] !== "draft") {
        if (["closed", "cancelled"].includes(previous["status"] as string))
          refuse(
            "WRONG_STATUS",
            "Kapanan ya da iptal edilen emir değişmez; gerekiyorsa yeniden açın."
          );
        if (
          product !== previous["product"] ||
          planned !== previous["planned_qty"]
        )
          refuse(
            "WRONG_STATUS",
            "Başlayan emrin ürünü ve miktarı değişmez. Kayıt yazılmadıysa Taslağa al'ı kullanın.",
            { field: "planned_qty" }
          );
        return free;
      }
      return {
        ...(previous === null ? production.nextCode() : {}),
        product_id: product,
        bom_revision_id: production.recipeOf(product).id,
        planned_qty: planned,
        ...free,
      };
    },
    canRemove: ({ status }) => {
      if (status !== "draft")
        refuse(
          "WRONG_STATUS",
          "Yalnız taslak emir silinir; başlayan emri iptal edin."
        );
    },
  });
  const withShortage = (rows: readonly StoredRow[]): StoredRow[] => {
    const needs = production.needsOf(
      rows
        .filter(({ status }) =>
          ["draft", "released", "in_progress"].includes(status as string)
        )
        .map(({ id }) => production.order(id))
    );
    return rows.map((row) => ({
      ...row,
      // Nothing more is made of an order that ended.
      left_qty: ["closed", "cancelled"].includes(row["status"] as string)
        ? null
        : Math.max(
            0,
            (row["planned_qty"] as number) - (row["good_qty"] as number)
          ),
      is_short: (needs.get(row.id) ?? []).some(({ missing }) => missing > 0),
    }));
  };
  const service: RecordService = {
    ...table,
    list: (query) => {
      const page = table.list(query);
      return { ...page, rows: withShortage(page.rows as readonly StoredRow[]) };
    },
    get: (id) => {
      const row = table.get(id);
      return row === null
        ? null
        : (withShortage([row as StoredRow])[0] as StoredRow);
    },
  };
  registry.sources.push({
    module: "workorders",
    find: (search, limit) =>
      table
        .list({
          search,
          filters: {},
          sort: { field: "code", direction: "desc" },
          offset: 0,
          limit,
        })
        .rows.map(({ code, id, product_name: product, status }) =>
          hit(
            "work_order",
            id,
            `${code as string} · ${product as string}`,
            labelOf(WORK_ORDER_STATUS_OPTIONS, status as string)
          )
        ),
  });

  // --- Malzeme ----------------------------------------------------------------------------
  const needsOf = (order: OrderRow): readonly Need[] =>
    production.needsOf([order]).get(order.id) as readonly Need[];
  const needRow = ({ head, ...need }: Need) => ({
    ...need,
    product: head.productId,
    code: head.code,
    name: head.name,
    type: head.type,
    unit: head.unit,
    isLotTracked: head.isLotTracked,
    isMade:
      recipes.forItem({ type: "product.product", id: head.productId }) !== null,
  });
  const freshRow = (id: string) => service.get(id);

  // --- Mamul ------------------------------------------------------------------------------
  /** The lot an order's product comes in as: one an order, opened at its first entry. */
  const outputLot = (
    order: OrderRow,
    { expiresOn, lotNo }: { expiresOn: string | null; lotNo: string }
  ): string | null => {
    const head = headOf(order.product_id);
    if (!head.isLotTracked) return null;
    if (order.output_lot_id !== null) return order.output_lot_id;
    if (head.expiryKind !== "none" && expiresOn === null)
      refuse("INVALID", "Lotun tarihini yazın.", { field: "expiresOn" });
    if (lotNo !== "" && lots.find(head, lotNo) !== null)
      refuse("CONFLICT", `${lotNo} numaralı lot zaten var.`, {
        field: "lotNo",
      });
    return stock.lots.getOrCreate({
      productId: head.productId as never,
      lotNo: lotNo || nextCode("lot", "L"),
      expiresOn,
      producedOn: clock.today(),
      unitCost: costing.unitCostOf(head.productId) as Price4,
    });
  };

  const lotStock = (lot: string): number =>
    (
      read.one<{ quantity: number }>(
        `SELECT ${heldOf("?")} AS quantity`,
        lot
      ) as { quantity: number }
    ).quantity;
  const postingRows = (order: string) => {
    const lines = read.all<{ posting: string }>(
      `SELECT m.source_id AS posting, p.name, u.symbol AS unit, m.quantity, l.lot_no AS lotNo, m.lot_id AS lot,
          m.unit_cost AS unitCost
        FROM ${POSTED}
        JOIN product_variant v ON v.id = m.variant_id JOIN product_product p ON p.id = v.product_id
        JOIN product_unit u ON u.id = p.base_unit_id LEFT JOIN stock_lot l ON l.id = m.lot_id
        WHERE g.work_order_id = ? AND m.reverses_id IS NULL ORDER BY m.id`,
      order
    );
    const reasons = new Map(
      read
        .all<{ id: string; name: string }>("SELECT id, name FROM mfg_reason")
        .map(({ id, name }) => [id, name])
    );
    return production.postingsOf(order).map((row) => ({
      id: row.id,
      kind: row.kind,
      at: row.at,
      note: row.note,
      isReversed: row.reversed_at !== null,
      reverseReason: row["reverse_reason"],
      scrap: row["scrap_qty"] as number,
      scrapReason: reasons.get(row["scrap_reason_id"] as string) ?? null,
      /** Taken by itself for an entry: the two are taken back together. */
      isOfEntry: row.output_id !== null,
      lines: lines.filter(({ posting }) => posting === row.id),
    }));
  };
  /** What was written at the stations, the newest first; a line taken back stays, marked. */
  const logOf = (order: string) =>
    read
      .all<{ readonly isReversed: number }>(
        `SELECT g.id, o.name AS operation, g.event, g.qty AS quantity, g.at, g.source, n.name AS reason,
            g.justification, c.name AS employee, r.justification AS reverseReason, r.id IS NOT NULL AS isReversed
          FROM mfg_operation_log g JOIN mfg_wo_operation o ON o.id = g.operation_id
          LEFT JOIN mfg_reason n ON n.id = g.reason_id LEFT JOIN employee_staff e ON e.id = g.employee_id
          LEFT JOIN party_contact c ON c.id = e.contact_id
          LEFT JOIN mfg_operation_log r ON r.reverses_id = g.id
          WHERE o.work_order_id = ? AND g.reverses_id IS NULL ORDER BY g.at DESC, g.id DESC`,
        order
      )
      .map((line) => ({ ...line, isReversed: line.isReversed === 1 }));
  const hasWork = (order: string): boolean =>
    read.one(
      `SELECT 1 FROM mfg_posting WHERE work_order_id = ?1 AND reversed_at IS NULL
        UNION ALL SELECT 1 FROM mfg_operation_log g JOIN mfg_wo_operation o ON o.id = g.operation_id
          WHERE o.work_order_id = ?1 AND g.reverses_id IS NULL
            AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = g.id)
        UNION ALL SELECT 1 FROM mfg_outsource j JOIN mfg_wo_operation o ON o.id = j.operation_id
          WHERE o.work_order_id = ?1 AND j.status <> 'cancelled' AND j.deleted_at IS NULL
        LIMIT 1`,
      order
    ) !== undefined;
  const touch = (id: string, patch: Record<string, unknown>): void => {
    orders.update(id, production.order(id).version, patch);
  };

  return {
    ...world.record(WORK_ORDER as never, service),
    ...operationTable(operations, "workorders", {
      "workorders.availability": operation({
        input: inOrder,
        run: ({ order }) => needsOf(production.order(order)).map(needRow),
      }),
      "workorders.detail": operation({
        input: inOrder,
        run: ({ order: id }) => {
          const order = production.order(id);
          const stations = new Map(
            read
              .all<{ id: string; name: string }>(
                "SELECT id, name FROM mfg_workcenter"
              )
              .map((row) => [row.id, row.name])
          );
          const down = new Set(
            read
              .all<{ id: string }>(
                `SELECT o.id FROM mfg_wo_operation o
                  WHERE o.work_order_id = ? AND o.deleted_at IS NULL AND ${IS_DOWN}`,
                id
              )
              .map((row) => row.id)
          );
          return {
            materials: needsOf(order).map(needRow),
            operations: production.operationsOf(id).map((row) => ({
              id: row.id,
              seq: row.seq,
              name: row.name,
              workcenter: row.workcenter_id,
              workcenterName: stations.get(row.workcenter_id),
              isOutsource: row.is_outsource === 1,
              status: row.status,
              isDown: down.has(row.id),
              setupMinutes: row.setup_min,
              unitSeconds: row.unit_sec,
              handed: production.handedTo(row),
              ...production.totalsOf(row.id),
            })),
            log: logOf(id),
            postings: postingRows(id),
            received: production.receivedOf(id),
            spoilt: production.spoiltOf(id),
            history: flow
              .history(id)
              .map(({ createdAt, reason: why, toState }) => ({
                at: createdAt,
                status: toState,
                reason: why,
              })),
            cost:
              order.status === "closed"
                ? JSON.parse(order["cost_json"] as string)
                : order.status === "draft"
                  ? null
                  : orderCost(order),
          };
        },
      }),
      "workorders.createMissing": operation({
        input: inOrder,
        undo: "Eksik yarı mamul emirleri",
        run: ({ order: id }) => {
          const order = production.order(id);
          const made = needsOf(order).filter(
            ({ head, missing }) =>
              missing > 0 &&
              recipes.forItem({
                type: "product.product",
                id: head.productId,
              }) !== null
          );
          if (made.length === 0)
            refuse("INVALID", "Üretilecek eksik yarı mamul yok.");
          return made.map(({ head, missing }) =>
            service.save(
              {
                id: null,
                version: null,
                values: {
                  product: head.productId,
                  planned_qty: missing,
                  due_on: order.due_on,
                },
              },
              null
            )
          );
        },
      }),
      "workorders.open": operation({
        input: z.object({
          product: IN.id,
          planned_qty: IN.quantity,
          due_on: IN.day.nullable().default(null),
          priority: z.number().int().min(0).max(9).nullable().default(0),
          warehouse: IN.id.nullable().default(null),
          note: IN.note,
          /** False: it waits as a draft. */
          isToStart: z.boolean().default(true),
        }),
        write: true,
        run: ({ isToStart, ...values }) => {
          const id = service.save({ id: null, version: null, values }, null);
          const warnings = isToStart ? steps.start(id) : [];
          return { id, code: production.order(id).code, warnings };
        },
      }),
      "workorders.release": operation({
        input: inOrder.extend({ reason: IN.note }),
        write: true,
        run: ({ order: id, reason: why }) => {
          const warnings = steps.start(id, why);
          return { ...freshRow(id), warnings };
        },
      }),
      "workorders.withdraw": operation({
        input: inOrder,
        write: true,
        run: ({ order: id }) => {
          production.order(id);
          if (hasWork(id))
            refuse(
              "WRONG_STATUS",
              "Emirde yazılmış iş var. Önce onu geri alın ya da emri iptal edin."
            );
          flow.move(id, "withdraw");
          production.hold(id);
          for (const row of production.materialsOf(id))
            materials.remove(row.id, row.version);
          for (const row of production.operationsOf(id))
            operationRows.remove(row.id, row.version);
          touch(id, { released_at: null, release_note: "" });
          return freshRow(id);
        },
      }),
      "workorders.issue.find": operation({
        input: inOrder.extend({ code: z.string().trim().min(1).max(200) }),
        run: ({ code, order: id }) => {
          const order = production.openOrder(id);
          const key = uniqueKey(code);
          // Two operations may use one material: the first that still needs it is meant.
          const needs = needsOf(order);
          const isOpen = ({ issued, required }: Need) => issued < required;
          for (const need of [
            ...needs.filter(isOpen),
            ...needs.filter((each) => !isOpen(each)),
          ]) {
            const { head } = need;
            const lot = head.isLotTracked ? lots.find(head, code) : null;
            if (lot === null && uniqueKey(head.code) !== key) continue;
            return {
              ...needRow(need),
              lot: lot?.id ?? null,
              lotNo: lot?.lotNo ?? null,
              expiresOn: lot?.expiresOn ?? null,
              lotQuantity: lot === null ? null : lotStock(lot.id),
            };
          }
          return refuse("NOT_FOUND", `${code} bu emrin malzemesi değil.`, {
            field: "code",
          });
        },
      }),
      "workorders.issue": operation({
        input: inOrder.extend({
          lines: z
            .array(
              z.object({
                material: IN.id,
                lot: IN.id.nullable().default(null),
                quantity: IN.quantity,
                warehouse: IN.id.nullable().default(null),
              })
            )
            .min(1, "Çekilecek malzemeyi seçin.")
            .max(500),
          reason: IN.note,
        }),
        write: true,
        run: ({ lines, order: id, reason: why }) => {
          production.openOrder(id);
          const known = new Map(
            production.materialsOf(id).map((row) => [row.id, row.product_id])
          );
          const heads = headsOf([...known.values()]);
          const { movements, warnings } = goods.leave(
            lines.map(({ lot, material, quantity, warehouse }) => {
              const head =
                heads.get(known.get(material) ?? "") ??
                refuse("NOT_FOUND", "Malzeme bu emirde yok.");
              if (lot !== null) lots.check({ head, lot, reason: why });
              return {
                head,
                lot,
                quantity,
                warehouse,
                line: material,
                kind: "production_issue",
              };
            })
          );
          const source = steps.post({ order: id, kind: "issue", note: why });
          stock.post(source, movements);
          production.hold(id);
          steps.settle(id);
          return { posting: source.id, warnings };
        },
      }),
      "workorders.receiveOutput": operation({
        input: inOrder.extend({
          /** None: all of it was spoilt. */
          quantity: IN.quantity.nullable().default(null),
          /** What was spoilt, of an order without operations: they say their own. */
          scrap: IN.quantity.nullable().default(null),
          scrapReason: IN.id.nullable().default(null),
          warehouse: IN.id.nullable().default(null),
          expiresOn: IN.day.nullable().default(null),
          lotNo: z.string().trim().max(60).default(""),
          note: IN.note,
        }),
        write: true,
        run: ({
          expiresOn,
          lotNo,
          note,
          order: id,
          quantity: entered,
          scrap,
          scrapReason,
          warehouse,
        }) => {
          const quantity = entered ?? 0;
          const order = production.openOrder(id);
          const head = headOf(order.product_id);
          if (quantity + (scrap ?? 0) === 0)
            refuse("INVALID", "Giren miktarı ya da fireyi yazın.", {
              field: "quantity",
            });
          if (production.operationsOf(id).length > 0) {
            if (scrap !== null)
              refuse("INVALID", "Bu emrin firesi operasyon kaydında yazılır.", {
                field: "scrap",
              });
            const left = production.goodOf(id) - production.receivedOf(id);
            if (quantity > left)
              refuse(
                "INVALID",
                `Son operasyondan ${said(Math.max(0, left), head)} sağlam bekliyor. Fazlası için önce operasyon kaydını girin.`,
                { field: "quantity", details: { left } }
              );
          }
          if (
            scrapReason !== null &&
            read.one(
              "SELECT 1 FROM mfg_reason WHERE id = ? AND kind = 'scrap' AND deleted_at IS NULL",
              scrapReason
            ) === undefined
          )
            refuse(
              "INVALID",
              "Bu neden fire nedeni değil; başka neden seçin.",
              {
                field: "scrapReason",
              }
            );
          // What was spoilt is in no lot and on no shelf.
          const lot =
            quantity === 0
              ? order.output_lot_id
              : outputLot(order, { expiresOn, lotNo });
          if (lot !== order.output_lot_id) touch(id, { output_lot_id: lot });
          const source = steps.post({
            order: id,
            kind: "output",
            note,
            scrap: {
              quantity: scrap ?? 0,
              reason: scrap === null ? null : scrapReason,
            },
          });
          if (quantity > 0)
            stock.post(source, [
              {
                variantId: head.variantId,
                warehouseId: (warehouse ??
                  order.output_warehouse_id ??
                  homeOf(head)) as WarehouseId,
                lotId: lot as never,
                direction: 1,
                quantity: quantity as Qty4,
                unitCost: costing.unitCostOf(head.productId) as Price4,
                kind: "production_output",
              },
            ]);
          production.refresh(id);
          const warnings = steps.consume(id);
          return {
            posting: source.id,
            lot,
            lotNo: lot === null ? null : lots.require(lot).lotNo,
            inspection:
              quantity === 0
                ? null
                : quality.expect({
                    product: head.productId,
                    stage: "final",
                    source: { type: ORDER_SOURCE, id },
                    lot,
                  }),
            warnings,
            isClosed: steps.settle(id),
          };
        },
      }),
      "workorders.posting.reverse": operation({
        input: z.object({ posting: IN.id, reason: whyIfTold() }),
        write: true,
        run: ({ posting, reason: why }) => {
          const asked =
            postings.get(posting) ?? refuse("NOT_FOUND", "Kayıt bulunamadı.");
          // Goods never stay in the warehouse without the materials they were made of.
          const entry =
            asked.output_id === null || asked.reversed_at !== null
              ? null
              : postings.get(asked.output_id as string);
          const row = entry ?? asked;
          if (row.reversed_at !== null)
            refuse("WRONG_STATUS", "Bu kayıt zaten geri alındı.");
          // An order closes by itself once it is full: taking its entry back opens it.
          if (production.order(row.work_order_id).status === "closed")
            steps.reopen(row.work_order_id, why);
          production.openOrder(row.work_order_id);
          const source = { type: POSTING_SOURCE, id: row.id };
          if (stock.reversalShortages(source).length > 0)
            refuse(
              "WRONG_STATUS",
              "Girişteki mal depodan çıkmış. Önce çıkışını geri alın."
            );
          // What the entry used by itself goes back to its shelf with it.
          for (const each of [
            row,
            ...postings.list({
              where: "output_id = ? AND reversed_at IS NULL",
              params: [row.id],
            }),
          ]) {
            stock.reverse({ type: POSTING_SOURCE, id: each.id });
            postings.update(each.id, each.version, {
              reversed_at: clock.now(),
              reverse_reason: why,
            });
          }
          production.hold(row.work_order_id);
          production.refresh(row.work_order_id);
          if (production.receivedOf(row.work_order_id) === 0)
            quality.drop([row.work_order_id]);
          return { posting };
        },
      }),
      "workorders.close": operation({
        input: inOrder,
        write: true,
        run: ({ order: id }) => {
          steps.close(id);
          return freshRow(id);
        },
      }),
      "workorders.reopen": operation({
        input: inOrder.extend({ reason }),
        write: true,
        run: ({ order: id, reason: why }) => {
          steps.reopen(id, why);
          return freshRow(id);
        },
      }),
      "workorders.cancel": operation({
        input: inOrder.extend({ reason: whyIfTold() }),
        write: true,
        run: ({ order: id, reason: why }) => {
          production.order(id);
          if (production.postingsOf(id).some((row) => row.reversed_at === null))
            refuse(
              "WRONG_STATUS",
              "Emre malzeme çekilmiş ya da mamulü girmiş. Önce bu kayıtları geri alın."
            );
          if (
            production.operationsOf(id).some((row) => production.isAway(row.id))
          )
            refuse(
              "WRONG_STATUS",
              "Emrin fasonda işi var. Önce dönüşünü girin."
            );
          flow.move(id, "cancel", why);
          production.hold(id);
          quality.drop([
            id,
            ...production.operationsOf(id).map((row) => row.id),
          ]);
          return freshRow(id);
        },
      }),
      "workorders.queue": operation({
        input: IN.noInput,
        run: () =>
          read.all(
            `SELECT o.id, o.seq, o.name, o.workcenter_id AS workcenter, o.status, t.id AS "order", t.code,
                p.name AS product, u.symbol AS unit, t.planned_qty AS planned, t.due_on AS dueOn,
                IFNULL(x.good_qty, 0) AS good, IFNULL(x.scrap_qty, 0) AS scrap, ${isLate()} AS isLate,
                o.is_outsource AS isOutsource, ${IS_DOWN} AS isDown
              FROM mfg_wo_operation o JOIN mfg_work_order t ON t.id = o.work_order_id
              JOIN product_product p ON p.id = t.product_id JOIN product_unit u ON u.id = p.base_unit_id
              LEFT JOIN mfg_operation_total x ON x.operation_id = o.id
              WHERE o.deleted_at IS NULL AND t.deleted_at IS NULL AND o.status <> 'done'
                AND t.status IN ('released', 'in_progress')
              ORDER BY o.workcenter_id, o.queue_order IS NULL, o.queue_order, t.priority DESC,
                t.due_on IS NULL, t.due_on, t.code, o.seq`
          ),
      }),
      "workorders.queue.reorder": operation({
        input: z.object({
          workcenter: IN.id,
          operations: z.array(IN.id).min(1).max(1_000),
        }),
        undo: "İş sırası",
        run: ({ operations: ids, workcenter }) => {
          const station =
            store<StoredRow & { readonly hourly_rate: number }>(
              "workcenter"
            ).get(workcenter) ??
            refuse("NOT_FOUND", "İş istasyonu bulunamadı.");
          ids.forEach((id, place) => {
            const row = production.operation(id);
            const isMoved = row.workcenter_id !== workcenter;
            if (isMoved && !["waiting", "ready"].includes(row.status))
              refuse(
                "WRONG_STATUS",
                `${row.name} başladı; başka istasyona geçmez.`
              );
            operationRows.update(id, row.version, {
              queue_order: place + 1,
              ...(isMoved
                ? {
                    workcenter_id: workcenter,
                    hourly_rate: station.hourly_rate,
                  }
                : {}),
            });
          });
          return { count: ids.length };
        },
      }),
    }),
  };
};

export type { WorkOrderParts };
export { workordersModule };
