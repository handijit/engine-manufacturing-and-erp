import { uniqueKey } from "@handijitcom/data";
import { requirementsOf } from "@handijitcom/domain-manufacturing";
import type { RecipeDetail } from "@handijitcom/domain-manufacturing";
import { mulDiv } from "@handijitcom/decimal";
import type { Qty4 } from "@handijitcom/decimal";
import type { VariantId } from "@handijitcom/domain-product";
import type {
  OperationStatus,
  PostingKind,
  WorkOrderStatus,
} from "@handijitcom/engine-manufacturing-and-erp";

import { refuse } from "../kit";
import { ONE, productRef } from "../recipes";
import type { MfgWorld, ProductHead, StoredRow } from "../world";
import type { Goods } from "../goods";
import { readLog } from "./log";
import type { LogLine, LogTotals } from "./log";
import type { OrderFlow } from "./flow";

/** Who the movements of an order name as their source. */
const POSTING_SOURCE = "mfg.posting";
/**
 * The postings (`g`) of an order with their movements (`m`). The order's postings are read first:
 * left to choose, SQLite walks every movement a posting ever wrote.
 */
const POSTED = `mfg_posting g CROSS JOIN stock_movement m
    ON m.source_type = '${POSTING_SOURCE}' AND m.source_id = g.id`;
/** Who holds a material for an order. */
const MATERIAL_SOURCE = "mfg.wo_material";

type OrderRow = StoredRow & {
  readonly code: string;
  readonly product_id: string;
  readonly bom_revision_id: string;
  readonly planned_qty: number;
  readonly due_on: string | null;
  readonly order_document_id: string | null;
  readonly output_lot_id: string | null;
  readonly output_warehouse_id: string | null;
  readonly closed_at: string | null;
  /** What it cost when it was closed; empty while it is not. */
  readonly cost_json: string;
  readonly status: WorkOrderStatus;
};
type OperationRow = StoredRow & {
  readonly work_order_id: string;
  readonly seq: number;
  readonly name: string;
  readonly workcenter_id: string;
  readonly setup_min: number;
  readonly unit_sec: number;
  readonly hourly_rate: number;
  readonly is_outsource: number;
  readonly status: OperationStatus;
};
type MaterialRow = StoredRow & {
  readonly product_id: string;
  readonly operation_seq: number | null;
  readonly required_qty: number;
};
type PostingRow = StoredRow & {
  readonly work_order_id: string;
  readonly kind: PostingKind;
  readonly at: string;
  readonly note: string;
  readonly reversed_at: string | null;
};

/** One material of an order against the stock. */
type Need = {
  /** Null while the order is a draft: it has no materials of its own yet. */
  readonly material: string | null;
  readonly head: ProductHead;
  readonly operation: number | null;
  readonly required: number;
  readonly issued: number;
  /** What is there for this order: usable, less what other orders hold. */
  readonly free: number;
  readonly missing: number;
};

/** The states an order's work is written in. */
const OPEN: readonly WorkOrderStatus[] = [
  "released",
  "in_progress",
  "completed",
];

/** An order for work to be made without its form: for a customer's line, from its own recipe. */
type PlannedOrder = {
  readonly product: string;
  readonly quantity: number;
  readonly dueOn: string | null;
  readonly document: string;
  readonly line: string;
};

type Production = {
  /** The next order's number with its key. */
  readonly nextCode: () => { readonly code: string; readonly code_key: string };
  /** Makes a draft for a customer's line; answers its id. */
  readonly plan: (order: PlannedOrder) => string;
  readonly order: (id: string) => OrderRow;
  /** The same; one that is not open for work is refused. */
  readonly openOrder: (id: string) => OrderRow;
  readonly recipeOf: (product: string) => RecipeDetail;
  readonly operation: (id: string) => OperationRow;
  readonly operationsOf: (order: string) => readonly OperationRow[];
  readonly materialsOf: (order: string) => readonly MaterialRow[];
  readonly postingsOf: (order: string) => readonly PostingRow[];
  /** What each material of an order took so far. */
  readonly issuedOf: (
    orders: readonly string[]
  ) => ReadonlyMap<
    string,
    { readonly quantity: number; readonly cost: number }
  >;
  readonly receivedOf: (order: string) => number;
  /** What the entries of an order without operations say was spoilt. */
  readonly spoiltOf: (order: string) => number;
  readonly totalsOf: (
    operation: string
  ) => Pick<LogTotals, "good" | "runMinutes" | "scrap">;
  /** The good quantity of an order: its last operation's, or what came in when it has none. */
  readonly goodOf: (order: string) => number;
  /** What the operation before it handed over; the planned quantity for the first. */
  readonly handedTo: (operation: OperationRow) => number;
  /** The materials of open and draft orders against the stock, each order on its own. */
  readonly needsOf: (
    orders: readonly OrderRow[]
  ) => ReadonlyMap<string, readonly Need[]>;
  /** Holds what an order still needs of each material; nothing once it is not open. */
  readonly hold: (order: string) => void;
  /**
   * Works out the totals and the states of an order's operations from their ledgers, and the
   * order's own state from them. A ledger that does not read is refused with its sentence.
   */
  readonly refresh: (order: string) => void;
  /** Whether some of an operation is at a firm. */
  readonly isAway: (operation: string) => boolean;
};

/** The state of an operation nobody has started here. */
const idleState = (
  { isAway, isBack }: { readonly isAway: boolean; readonly isBack: boolean },
  isFed: boolean
): OperationStatus => {
  if (isAway) return "outsourced";
  if (isBack) return "done";
  return isFed ? "ready" : "waiting";
};

const createProduction = (
  world: MfgWorld,
  { flow, goods }: { readonly flow: OrderFlow; readonly goods: Goods }
): Production => {
  const { data, headsOf, homeOf, read, recipes, stock, store } = world;
  const orders = store<OrderRow>("work_order");
  const operations = store<OperationRow>("wo_operation");
  const materials = store<MaterialRow>("wo_material");

  const order: Production["order"] = (id) =>
    orders.get(id) ?? refuse("NOT_FOUND", "Üretim emri bulunamadı.");
  const openOrder: Production["openOrder"] = (id) => {
    const row = order(id);
    if (!OPEN.includes(row.status))
      refuse(
        "WRONG_STATUS",
        row.status === "draft"
          ? `${row.code} henüz başlatılmadı.`
          : `${row.code} ${row.status === "closed" ? "kapalı" : "iptal edildi"}; kayıt yazılmaz.`,
        { details: { status: row.status } }
      );
    return row;
  };
  const operation: Production["operation"] = (id) =>
    operations.get(id) ?? refuse("NOT_FOUND", "Operasyon bulunamadı.");
  const operationsOf: Production["operationsOf"] = (id) =>
    operations.list({
      where: "work_order_id = ?",
      params: [id],
      orderBy: "seq",
    });
  const materialsOf: Production["materialsOf"] = (id) =>
    materials.list({
      where: "work_order_id = ?",
      params: [id],
      orderBy: "operation_seq, id",
    });
  const postingsOf: Production["postingsOf"] = (id) =>
    store<PostingRow>("posting").list({
      where: "work_order_id = ?",
      params: [id],
      orderBy: "at DESC, id DESC",
    });
  const issuedOf: Production["issuedOf"] = (ids) => {
    const issued = new Map<string, { quantity: number; cost: number }>();
    for (const { cost, material, quantity } of read.all<{
      material: string;
      quantity: number;
      cost: number;
    }>(
      `SELECT m.source_line_id AS material, m.quantity, m.unit_cost AS cost
        FROM ${POSTED}
        WHERE g.work_order_id IN (SELECT value FROM json_each(?)) AND g.kind = 'issue' AND g.reversed_at IS NULL`,
      JSON.stringify(ids)
    )) {
      const before = issued.get(material) ?? { quantity: 0, cost: 0 };
      issued.set(material, {
        quantity: before.quantity + quantity,
        cost: before.cost + mulDiv(quantity, cost, ONE),
      });
    }
    return issued;
  };
  const receivedOf: Production["receivedOf"] = (id) =>
    (
      read.one<{ quantity: number }>(
        `SELECT IFNULL(SUM(m.quantity), 0) AS quantity FROM ${POSTED}
          WHERE g.work_order_id = ? AND g.kind = 'output' AND g.reversed_at IS NULL`,
        id
      ) as { quantity: number }
    ).quantity;
  const spoiltOf: Production["spoiltOf"] = (id) =>
    (
      read.one<{ quantity: number }>(
        `SELECT IFNULL(SUM(scrap_qty), 0) AS quantity FROM mfg_posting
          WHERE work_order_id = ? AND reversed_at IS NULL`,
        id
      ) as { quantity: number }
    ).quantity;
  const totalsOf: Production["totalsOf"] = (id) =>
    read.one<Pick<LogTotals, "good" | "runMinutes" | "scrap">>(
      `SELECT good_qty AS good, scrap_qty AS scrap, run_min AS runMinutes
        FROM mfg_operation_total WHERE operation_id = ?`,
      id
    ) as Pick<LogTotals, "good" | "runMinutes" | "scrap">;
  const goodOf: Production["goodOf"] = (id) => {
    const last = operationsOf(id).at(-1);
    return last === undefined ? receivedOf(id) : totalsOf(last.id).good;
  };
  const handedTo: Production["handedTo"] = ({ seq, work_order_id: id }) => {
    const before = operationsOf(id).findLast((row) => row.seq < seq);
    return before === undefined
      ? order(id).planned_qty
      : totalsOf(before.id).good;
  };
  const recipeOf: Production["recipeOf"] = (product) =>
    recipes.forItem(productRef(product)) ??
    refuse(
      "INVALID",
      `${world.headOf(product).name} ürününün yürürlükte reçetesi yok. Önce reçetesini yazıp yürürlüğe alın.`,
      { field: "product", details: { reason: "noRecipe" } }
    );

  const needsOf: Production["needsOf"] = (rows) => {
    const issued = issuedOf(rows.map(({ id }) => id));
    const asked = rows.map((row) => ({
      row,
      lines:
        row.status === "draft"
          ? requirementsOf(recipeOf(row.product_id), row.planned_qty).map(
              ({ item, operationSeq, quantity }) => ({
                id: null,
                product_id: item.id,
                operation_seq: operationSeq,
                required_qty: quantity,
              })
            )
          : materialsOf(row.id),
    }));
    const heads = headsOf([
      ...new Set(
        asked.flatMap(({ lines }) => lines.map((line) => line.product_id))
      ),
    ]);
    const variants = [...heads.values()].map(({ variantId }) => variantId);
    const usable = goods.usable(variants);
    // What each order holds, so its own hold is not taken for another's.
    const held = new Map<string, number>();
    const own = new Map<string, number>();
    for (const { quantity, source, variant } of read.all<{
      variant: string;
      source: string;
      quantity: number;
    }>(
      `SELECT variant_id AS variant, source_id AS source, quantity FROM stock_reservation
        WHERE variant_id IN (SELECT value FROM json_each(?)) AND released_at IS NULL
          AND quantity > 0 AND deleted_at IS NULL`,
      JSON.stringify(variants)
    )) {
      held.set(variant, (held.get(variant) ?? 0) + quantity);
      own.set(source, quantity);
    }
    return new Map(
      asked.map(({ lines, row }) => {
        const free = new Map<string, number>();
        for (const line of lines) {
          const { variantId } = heads.get(line.product_id) as ProductHead;
          free.set(
            variantId,
            (free.get(variantId) ??
              (usable.get(variantId) ?? 0) - (held.get(variantId) ?? 0)) +
              (own.get(line.id ?? "") ?? 0)
          );
        }
        return [
          row.id,
          lines.map((line): Need => {
            const head = heads.get(line.product_id) as ProductHead;
            const there = Math.max(0, free.get(head.variantId) as number);
            const taken = issued.get(line.id ?? "")?.quantity ?? 0;
            const left = Math.max(0, line.required_qty - taken);
            free.set(head.variantId, there - Math.min(there, left));
            return {
              material: line.id,
              head,
              operation: line.operation_seq,
              required: line.required_qty,
              issued: taken,
              free: there,
              missing: Math.max(0, left - there),
            };
          }),
        ];
      })
    );
  };

  const hold: Production["hold"] = (id) => {
    const { status } = order(id);
    const isHeld = status === "released" || status === "in_progress";
    const issued = issuedOf([id]);
    const rows = materialsOf(id);
    const heads = headsOf(rows.map((row) => row.product_id));
    for (const row of rows) {
      const source = { type: MATERIAL_SOURCE, id: row.id };
      const head = heads.get(row.product_id) as ProductHead;
      const left = row.required_qty - (issued.get(row.id)?.quantity ?? 0);
      if (isHeld && left > 0)
        stock.reserve({
          source,
          variantId: head.variantId as string as VariantId,
          warehouseId: homeOf(head),
          quantity: left as Qty4,
        });
      else stock.release(source);
    }
  };

  /** The jobs of an operation at a firm: still there, or all of them back. */
  const awayOf = (id: string): { isAway: boolean; hasBeen: boolean } => {
    const jobs = read.all<{ status: string }>(
      `SELECT status FROM mfg_outsource WHERE operation_id = ? AND status <> 'cancelled' AND deleted_at IS NULL`,
      id
    );
    return {
      isAway: jobs.some(({ status }) => status !== "returned"),
      hasBeen: jobs.length > 0,
    };
  };
  const keepTotals = (id: string, totals: LogTotals): void => {
    data.db
      .prepare(
        `INSERT INTO mfg_operation_total (operation_id, good_qty, scrap_qty, run_min, down_min)
          VALUES (?1, ?2, ?3, ?4, ?5)
          ON CONFLICT (operation_id) DO UPDATE SET good_qty = ?2, scrap_qty = ?3, run_min = ?4, down_min = ?5`
      )
      .run(
        id,
        totals.good,
        totals.scrap,
        totals.runMinutes,
        totals.downMinutes
      );
  };
  /** Whether work has begun on an order and whether all of it is done. */
  const progressOf = (row: OrderRow): { begun: boolean; done: boolean } => {
    const rows = operationsOf(row.id);
    if (rows.length === 0) {
      const made = receivedOf(row.id) + spoiltOf(row.id);
      return { begun: made > 0, done: made >= row.planned_qty };
    }
    let fed = row.planned_qty;
    let isFed = true;
    let begun = false;
    let done = true;
    for (const each of rows) {
      const { problem, totals } = readLog(
        read.all<LogLine>(
          `SELECT g.event, g.at, g.qty, g.source FROM mfg_operation_log g
            WHERE g.operation_id = ? AND g.reverses_id IS NULL
              AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = g.id)
            ORDER BY g.at, g.created_at, g.id`,
          each.id
        )
      );
      if (problem !== undefined)
        return refuse("WRONG_STATUS", problem, {
          details: { reason: "sequence", operation: each.id },
        });
      keepTotals(each.id, totals);
      const { hasBeen, isAway } = awayOf(each.id);
      const { good, scrap, state } = totals;
      const status: OperationStatus =
        state === null
          ? idleState({ isAway, isBack: hasBeen && good + scrap >= fed }, isFed)
          : state === "down"
            ? "paused"
            : state === "done" && isAway
              ? "outsourced"
              : state;
      if (status !== each.status)
        operations.update(each.id, each.version, { status });
      begun ||= state !== null || hasBeen;
      done &&= status === "done";
      isFed = good > 0 || status === "done";
      fed = good;
    }
    return { begun, done };
  };
  const refresh: Production["refresh"] = (id) => {
    const { begun, done } = progressOf(order(id));
    if (begun && order(id).status === "released") flow.move(id, "start");
    const { status } = order(id);
    if (done && status === "in_progress") flow.move(id, "complete");
    if (!done && status === "completed") flow.move(id, "resume");
  };

  const nextOrderCode: Production["nextCode"] = () => {
    const code = world.nextCode("work_order", "UE");
    return { code, code_key: uniqueKey(code) };
  };
  return {
    nextCode: nextOrderCode,
    plan: ({ document, dueOn, line, product, quantity }) =>
      orders.insert({
        ...nextOrderCode(),
        product_id: product,
        bom_revision_id: recipeOf(product).id,
        planned_qty: quantity,
        due_on: dueOn,
        order_document_id: document,
        order_line_id: line,
      }).id,
    order,
    openOrder,
    recipeOf,
    operation,
    operationsOf,
    materialsOf,
    postingsOf,
    issuedOf,
    receivedOf,
    spoiltOf,
    totalsOf,
    goodOf,
    handedTo,
    needsOf,
    hold,
    refresh,
    isAway: (id) => awayOf(id).isAway,
  };
};

export type {
  MaterialRow,
  Need,
  OperationRow,
  OrderRow,
  PostingRow,
  Production,
};
export { createProduction, POSTED, POSTING_SOURCE };
