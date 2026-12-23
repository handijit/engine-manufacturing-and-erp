import type { Price4, Qty4 } from "@handijitcom/decimal";
import type { WarehouseId } from "@handijitcom/domain-stock";
import { labelOf } from "@handijitcom/engine-manufacturing-and-erp";
import {
  OPERATION_STATUS_OPTIONS,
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
import type { LotRules } from "../lots";
import type { OrderCost } from "../production/costs";
import { STANDS } from "../production/events";
import type { OrderFlow } from "../production/flow";
import { POSTING_SOURCE } from "../production/orders";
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

const RUNNING: ReadonlySet<string> = new Set([
  "running",
  "paused",
  "outsourced",
]);
const WAITING_FOR = "('draft', 'released', 'in_progress')";
const inOrder = z.object({ order: IN.id });
const reason = z.string().trim().min(1, "Nedenini yazın.").max(300);

const LAST_GOOD = `(SELECT IFNULL(x.good_qty, 0) FROM mfg_wo_operation o
    LEFT JOIN mfg_operation_total x ON x.operation_id = o.id
    WHERE o.work_order_id = t.id AND o.deleted_at IS NULL ORDER BY o.seq DESC LIMIT 1)`;
const RECEIVED = `(SELECT IFNULL(SUM(m.quantity), 0) FROM mfg_posting g
    JOIN stock_movement m ON m.source_type = '${POSTING_SOURCE}' AND m.source_id = g.id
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
};

/** `workorders`: an order from its draft to its close, with what it took and gave. */
const workordersModule = (
  world: MfgWorld,
  { costing, flow, goods, lots, orderCost, production, quality }: WorkOrderParts
): OperationTable => {
  const { clock, data, headOf, headsOf, homeOf, nextCode, operations, read } =
    world;
  const { recipes, registry, stock, store } = world;
  const orders = store<OrderRow>("work_order");
  const materials = store("wo_material");
  const steps = store<OperationRow>("wo_operation");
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
        WHERE o.work_order_id = t.id AND o.deleted_at IS NULL) AS scrap_qty,
      r.revision, d.number AS order_number, t.order_document_id AS customer_order, l.lot_no, t.output_lot_id AS lot,
      (SELECT o.workcenter_id FROM mfg_wo_operation o WHERE o.work_order_id = t.id
        AND o.deleted_at IS NULL AND o.status <> 'done' ORDER BY o.seq LIMIT 1) AS workcenter,
      NULLIF(t.release_note, '') AS release_note, t.released_at, t.closed_at, ${isLate()} AS is_late,
      t.bom_revision_id AS recipe`,
    joins: `JOIN product_product p ON p.id = t.product_id
      JOIN product_unit u ON u.id = p.base_unit_id JOIN manufacturing_recipe r ON r.id = t.bom_revision_id
      LEFT JOIN commercialdocument_document d ON d.id = t.order_document_id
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
            "Serbest bırakılan emrin ürünü ve miktarı değişmez. İşe başlanmadıysa Taslağa al'ı kullanın.",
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
          "Yalnız taslak emir silinir; serbest bırakılan emri iptal edin."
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
  const post = (order: string, kind: PostingRow["kind"], note: string) => {
    const { id } = postings.insert({
      work_order_id: order,
      kind,
      at: clock.now(),
      note,
    });
    return { type: POSTING_SOURCE, id };
  };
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
        `SELECT IFNULL(SUM(b.quantity), 0) AS quantity FROM stock_balance b
          JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual' WHERE b.lot_key = ?`,
        lot
      ) as { quantity: number }
    ).quantity;
  const postingRows = (order: string) => {
    const lines = read.all<{ posting: string }>(
      `SELECT m.source_id AS posting, p.name, u.symbol AS unit, m.quantity, l.lot_no AS lotNo, m.lot_id AS lot,
          m.unit_cost AS unitCost
        FROM mfg_posting g JOIN stock_movement m ON m.source_type = '${POSTING_SOURCE}' AND m.source_id = g.id
        JOIN product_variant v ON v.id = m.variant_id JOIN product_product p ON p.id = v.product_id
        JOIN product_unit u ON u.id = p.base_unit_id LEFT JOIN stock_lot l ON l.id = m.lot_id
        WHERE g.work_order_id = ? AND m.reverses_id IS NULL ORDER BY m.id`,
      order
    );
    return production.postingsOf(order).map((row) => ({
      id: row.id,
      kind: row.kind,
      at: row.at,
      note: row.note,
      isReversed: row.reversed_at !== null,
      reverseReason: row["reverse_reason"],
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
      "workorders.release": operation({
        input: inOrder.extend({ reason: IN.note }),
        write: true,
        run: ({ order: id, reason: why }) => {
          const order = production.order(id);
          if (order.status !== "draft")
            refuse("WRONG_STATUS", `${order.code} zaten serbest bırakıldı.`);
          const recipe = production.recipeOf(order.product_id);
          const needs = needsOf(order);
          const short = needs.filter(({ missing }) => missing > 0);
          if (short.length > 0 && why === "")
            refuse(
              "INVALID",
              `Eksik malzeme var: ${short
                .map(
                  ({ head, missing }) => `${head.name} ${said(missing, head)}`
                )
                .join(", ")}. Yine de bırakmak için gerekçe yazın.`,
              { field: "reason", details: { reason: "shortage" } }
            );
          for (const { head, operation: seq, required } of needs)
            materials.insert({
              work_order_id: id,
              product_id: head.productId,
              operation_seq: seq,
              required_qty: required,
            });
          for (const row of recipe.operations)
            steps.insert({
              work_order_id: id,
              seq: row.seq,
              name: row.name,
              workcenter_id: row.workCenter.id,
              setup_min: row.setupMinutes,
              unit_sec: row.unitSeconds,
              // The station as it is today: the recipe may be older than its card.
              ...(read.one<{ hourly_rate: number; is_outsource: number }>(
                "SELECT hourly_rate, is_outsource FROM mfg_workcenter WHERE id = ?",
                row.workCenter.id
              ) as { hourly_rate: number; is_outsource: number }),
            });
          touch(id, {
            bom_revision_id: recipe.id,
            released_at: clock.now(),
            release_note: short.length > 0 ? why : "",
          });
          flow.move(id, "release");
          production.hold(id);
          production.refresh(id);
          return freshRow(id);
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
            steps.remove(row.id, row.version);
          touch(id, { released_at: null, release_note: "" });
          return freshRow(id);
        },
      }),
      "workorders.issue.find": operation({
        input: inOrder.extend({ code: z.string().trim().min(1).max(200) }),
        run: ({ code, order: id }) => {
          const order = production.openOrder(id);
          const key = uniqueKey(code);
          for (const need of needsOf(order)) {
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
          const source = post(id, "issue", why);
          stock.post(source, movements);
          production.hold(id);
          return { posting: source.id, warnings };
        },
      }),
      "workorders.receiveOutput": operation({
        input: inOrder.extend({
          quantity: IN.quantity,
          warehouse: IN.id.nullable().default(null),
          expiresOn: IN.day.nullable().default(null),
          lotNo: z.string().trim().max(60).default(""),
          note: IN.note,
        }),
        write: true,
        run: ({ expiresOn, lotNo, note, order: id, quantity, warehouse }) => {
          const order = production.openOrder(id);
          const head = headOf(order.product_id);
          if (production.operationsOf(id).length > 0) {
            const left = production.goodOf(id) - production.receivedOf(id);
            if (quantity > left)
              refuse(
                "INVALID",
                `Son operasyondan ${said(Math.max(0, left), head)} sağlam bekliyor. Fazlası için önce operasyon kaydını girin.`,
                { field: "quantity", details: { left } }
              );
          }
          const lot = outputLot(order, { expiresOn, lotNo });
          if (lot !== order.output_lot_id) touch(id, { output_lot_id: lot });
          const source = post(id, "output", note);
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
          return {
            posting: source.id,
            lot,
            lotNo: lot === null ? null : lots.require(lot).lotNo,
            inspection: quality.expect({
              product: head.productId,
              stage: "final",
              source: { type: ORDER_SOURCE, id },
              lot,
            }),
          };
        },
      }),
      "workorders.posting.reverse": operation({
        input: z.object({ posting: IN.id, reason }),
        write: true,
        run: ({ posting, reason: why }) => {
          const row =
            postings.get(posting) ?? refuse("NOT_FOUND", "Kayıt bulunamadı.");
          production.openOrder(row.work_order_id);
          if (row.reversed_at !== null)
            refuse("WRONG_STATUS", "Bu kayıt zaten geri alındı.");
          const source = { type: POSTING_SOURCE, id: row.id };
          if (stock.reversalShortages(source).length > 0)
            refuse(
              "WRONG_STATUS",
              "Girişteki mal depodan çıkmış. Önce çıkışını geri alın."
            );
          stock.reverse(source);
          postings.update(row.id, row.version, {
            reversed_at: clock.now(),
            reverse_reason: why,
          });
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
          const order = production.openOrder(id);
          const steps_ = production.operationsOf(id);
          const running = steps_.find(({ status }) => RUNNING.has(status));
          if (running !== undefined)
            refuse(
              "WRONG_STATUS",
              `${running.name} operasyonu sürüyor (${labelOf(OPERATION_STATUS_OPTIONS, running.status)}). Önce bitirin.`
            );
          const received = production.receivedOf(id);
          const good = production.goodOf(id);
          if (received === 0)
            refuse(
              "WRONG_STATUS",
              "Emirden mamul girmedi. Üretilmeyecekse emri iptal edin."
            );
          if (received !== good) {
            const head = headOf(order.product_id);
            refuse(
              "WRONG_STATUS",
              `Son operasyonda ${said(good, head)} sağlam var, depoya ${said(received, head)} girdi. Önce kalanı girin.`
            );
          }
          touch(id, {
            closed_at: clock.now(),
            cost_json: JSON.stringify(orderCost(order)),
          });
          flow.move(id, "close");
          production.hold(id);
          return freshRow(id);
        },
      }),
      "workorders.reopen": operation({
        input: inOrder.extend({ reason }),
        write: true,
        run: ({ order: id, reason: why }) => {
          production.order(id);
          flow.move(id, "reopen", why);
          touch(id, { closed_at: null, cost_json: "{}" });
          return freshRow(id);
        },
      }),
      "workorders.cancel": operation({
        input: inOrder.extend({ reason }),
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
            steps.update(id, row.version, {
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
