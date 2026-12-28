import type { Qty4 } from "@handijitcom/decimal";
import { today } from "@handijitcom/date";
import { mulDiv } from "@handijitcom/decimal";
import {
  labelOf,
  OPERATION_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";

import type { Equipment } from "../equipment";
import type { Goods } from "../goods";
import { said } from "../goods";
import { refuse } from "../kit";
import type { MfgWorld, ProductHead } from "../world";
import type { OrderCost } from "./costs";
import type { OrderFlow } from "./flow";
import { POSTING_SOURCE } from "./orders";
import type { Need, OrderRow, PostingRow, Production } from "./orders";

const RUNNING: ReadonlySet<string> = new Set([
  "running",
  "paused",
  "outsourced",
]);

type OrderSteps = {
  /** Writes an issue or an entry; an issue taken for an entry names it, and is taken back with it. */
  readonly post: (posting: {
    readonly order: string;
    readonly kind: PostingRow["kind"];
    readonly note?: string;
    readonly output?: string | null;
    readonly scrap?: {
      readonly quantity: number;
      readonly reason: string | null;
    };
  }) => { readonly type: typeof POSTING_SOURCE; readonly id: string };
  /**
   * Starts a draft: its recipe is copied, its materials are held, its operations wait at their
   * stations. What is missing or broken is said, never in the way.
   */
  readonly start: (order: string, why?: string) => readonly string[];
  /**
   * Takes what the goods made so far used of the materials without a lot, less what was already
   * taken; says what went below zero, and which lots are still to be read.
   */
  readonly consume: (order: string) => readonly string[];
  /** Closes an order; what is still open is refused with its sentence. */
  readonly close: (order: string) => void;
  /** Closes an order once all of its plan is made, in the warehouse and its lots are read. */
  readonly settle: (order: string) => boolean;
  readonly reopen: (order: string, why: string) => void;
};

type StepParts = {
  readonly equipment: Equipment;
  readonly flow: OrderFlow;
  readonly goods: Goods;
  readonly orderCost: (order: OrderRow) => OrderCost;
  readonly production: Production;
};

/** What moves an order on: its start, what it uses by itself, and its close. */
const createOrderSteps = (
  { clock, headOf, headsOf, read, stock, store }: MfgWorld,
  { equipment, flow, goods, orderCost, production }: StepParts
): OrderSteps => {
  const orders = store<OrderRow>("work_order");
  const materials = store("wo_material");
  const operations = store("wo_operation");
  const postings = store<PostingRow>("posting");
  const reopenings = store("reopening");
  const touch = (id: string, patch: Record<string, unknown>): void => {
    orders.update(id, production.order(id).version, patch);
  };

  const post: OrderSteps["post"] = ({
    kind,
    note = "",
    order,
    output = null,
    scrap = { quantity: 0, reason: null },
  }) => ({
    type: POSTING_SOURCE,
    id: postings.insert({
      work_order_id: order,
      kind,
      at: clock.now(),
      note,
      output_id: output,
      scrap_qty: scrap.quantity,
      scrap_reason_id: scrap.reason,
    }).id,
  });

  /** What was spoilt at an operation or after it: the material it took went with it. */
  const spoiltFrom = (id: string): ((seq: number | null) => number) => {
    const spoilt = production.operationsOf(id).map(({ id: each, seq }) => ({
      seq,
      scrap: production.totalsOf(each).scrap,
    }));
    // Without operations it is said with the goods' entry, of every material.
    const atEntry = production.spoiltOf(id);
    return (from) =>
      atEntry +
      spoilt
        .filter(({ seq }) => from === null || seq >= from)
        .reduce((sum, { scrap }) => sum + scrap, 0);
  };
  /** What each material still owes to the goods made so far. */
  const dueOf = (
    order: OrderRow
  ): readonly {
    readonly material: string;
    readonly head: ProductHead;
    readonly due: number;
  }[] => {
    const received = production.receivedOf(order.id);
    const spoilt = spoiltFrom(order.id);
    const issued = production.issuedOf([order.id]);
    const rows = production.materialsOf(order.id);
    const heads = headsOf(rows.map((row) => row.product_id));
    return rows
      .map((row) => ({
        material: row.id,
        head: heads.get(row.product_id) as ProductHead,
        due:
          mulDiv(
            row.required_qty,
            received + spoilt(row.operation_seq),
            order.planned_qty
          ) - (issued.get(row.id)?.quantity ?? 0),
      }))
      .filter(({ due }) => due > 0);
  };

  const consume: OrderSteps["consume"] = (id) => {
    const due = dueOf(production.order(id));
    const loose = due.filter(({ head }) => !head.isLotTracked);
    const tracked = new Set(
      due.flatMap(({ head }) => (head.isLotTracked ? [head.name] : []))
    );
    const toRead =
      tracked.size === 0
        ? []
        : [
            `Lotu okutulmadı: ${[...tracked].join(", ")}. Malzeme çek'ten seçin; emir ondan sonra kapanır.`,
          ];
    if (loose.length === 0) return toRead;
    const { movements, warnings } = goods.leave(
      loose.map(({ due: quantity, head, material }) => ({
        head,
        lot: null,
        quantity,
        line: material,
        kind: "production_issue",
      }))
    );
    // Materials are taken for goods that came in, so the last entry is there.
    const { id: output } = production
      .postingsOf(id)
      .find(
        (row) => row.kind === "output" && row.reversed_at === null
      ) as PostingRow;
    stock.post(post({ order: id, kind: "issue", output }), movements);
    production.hold(id);
    return [...warnings, ...toRead];
  };

  const close: OrderSteps["close"] = (id) => {
    const order = production.openOrder(id);
    const running = production
      .operationsOf(id)
      .find(({ status }) => RUNNING.has(status));
    if (running !== undefined)
      refuse(
        "WRONG_STATUS",
        `${running.name} operasyonu sürüyor (${labelOf(OPERATION_STATUS_OPTIONS, running.status)}). Önce bitirin.`
      );
    const received = production.receivedOf(id);
    const good = production.goodOf(id);
    if (received + production.spoiltOf(id) === 0)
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
    consume(id);
    touch(id, {
      closed_at: clock.now(),
      cost_json: JSON.stringify(orderCost(order)),
    });
    flow.move(id, "close");
    production.hold(id);
  };

  return {
    post,
    consume,
    close,
    start: (id, why = "") => {
      const order = production.order(id);
      if (order.status !== "draft")
        refuse("WRONG_STATUS", `${order.code} zaten başlatıldı.`);
      const recipe = production.recipeOf(order.product_id);
      const needs = production.needsOf([order]).get(id) as readonly Need[];
      const short = needs.filter(({ missing }) => missing > 0);
      for (const { head, operation: seq, required } of needs)
        materials.insert({
          work_order_id: id,
          product_id: head.productId,
          operation_seq: seq,
          required_qty: required,
        });
      for (const row of recipe.operations)
        operations.insert({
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
      const stations = recipe.operations.map(({ workCenter }) => workCenter.id);
      return [
        ...(short.length === 0
          ? []
          : [
              `Eksik malzeme: ${short
                .map(
                  ({ head, missing }) =>
                    `${head.name} ${said(missing as Qty4, head)}`
                )
                .join(", ")}.`,
            ]),
        ...(stations.length === 0 ? [] : equipment.pressingAt(stations)).map(
          ({ name, state }) =>
            state === "faulty"
              ? `${name} arızalı.`
              : `${name} için bakım zamanı geldi.`
        ),
      ];
    },
    settle: (id) => {
      const order = production.order(id);
      if (order.status !== "in_progress" && order.status !== "completed")
        return false;
      const received = production.receivedOf(id);
      if (
        received + production.spoiltOf(id) === 0 ||
        received !== production.goodOf(id) ||
        received + spoiltFrom(id)(null) < order.planned_qty ||
        production.operationsOf(id).some(({ status }) => RUNNING.has(status)) ||
        dueOf(order).some(({ head }) => head.isLotTracked)
      )
        return false;
      close(id);
      return true;
    },
    reopen: (id, why) => {
      const { closed_at: closed, cost_json: cost } = production.order(id);
      flow.move(id, "reopen", why);
      // The day it was closed on keeps its cost; closed and opened on one day, it never was.
      if (today({ now: Date.parse(closed as string) }) < clock.today())
        reopenings.insert({
          work_order_id: id,
          closed_at: closed,
          reopened_at: clock.now(),
          cost_json: cost,
        });
      touch(id, { closed_at: null, cost_json: "{}" });
    },
  };
};

export type { OrderSteps };
export { createOrderSteps };
