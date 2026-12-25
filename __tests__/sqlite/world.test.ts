// S14: the promises of the engine document's section 3.4, after every step of random worlds in
// which goods come, are made, controlled, sent, taken back and moulds and machines wear.
import { checkWorlds, runWorld } from "@handijitcom/engine-kit/testing";
import type { Invariant, WorldStep } from "@handijitcom/engine-kit/testing";
import type { MfgWorld } from "@handijitcom/engine-manufacturing-and-erp/sqlite";
import { createTestWorld } from "@handijitcom/engine-manufacturing-and-erp/testing";
import type { TestWorld } from "@handijitcom/engine-manufacturing-and-erp/testing";
import type { ReportDefinition } from "@handijitcom/report";
import { expect, it } from "vitest";

import { datedReports, reportsOn } from "../support/past";
import type { Readings } from "../support/past";

const ONE = 10_000;
const TODAY = "2026-12-22";
const DAY = 24 * 60 * 60_000;

type Given = { readonly id: string; readonly version: number };
type World = TestWorld & {
  readonly engine: MfgWorld;
  readonly top: string;
  readonly screw: string;
  readonly table: string;
  readonly supplier: string;
  readonly customer: string;
  readonly reasons: { readonly scrap: string; readonly downtime: string };
  /** Rows that may only be added to, as they were first seen. */
  readonly seen: Map<string, string>;
  readonly today: () => string;
  /** Keeps the reports of the day that ends, and goes on to the next one. */
  readonly nextDay: () => void;
  /** The reports of the days gone by, as they read when each ended. */
  readonly past: Map<string, Readings>;
  readonly reports: readonly ReportDefinition[];
};

const setup = (): World => {
  let engine: MfgWorld | undefined;
  let now = Date.parse("2026-12-22T05:00:00.000Z");
  const opened = createTestWorld({
    // Every look at the clock is some seconds later: the stations' minutes add up.
    now: () => (now += 3_000),
    sector: {
      operations: (inside) => {
        engine = inside;
        return {};
      },
    },
  });
  // The open file's own connection: a second one for every read would be most of the time.
  const read: TestWorld["read"] = (sql, ...params) =>
    (engine as MfgWorld).read.all(sql, ...params);
  const world = { ...opened, read };
  const save = (channel: string, values: object) =>
    world.call<Given>(`${channel}:save`, values);
  const goods = (name: string, type: string, isTracked: boolean) =>
    save("catalog.product", {
      name,
      type,
      ...(isTracked ? { lot_tracked: true, expiry_kind: "none" } : {}),
    }).id;
  const top = goods("Tabla", "raw", true);
  const screw = goods("Vida", "raw", false);
  const table = goods("Masa", "finished", true);
  const [cut, mount] = ["Kesim", "Montaj"].map(
    (name) => save("bom.workcenter", { name }).id
  );
  const recipe = save("bom.bom", {
    product: table,
    valid_from: TODAY,
    components: [
      { product: top, quantity: ONE, operation: 1 },
      { product: screw, quantity: 4 * ONE, operation: 2 },
    ],
    operations: [
      { name: "Kesim", workcenter: cut, unit_seconds: 60 },
      { name: "Montaj", workcenter: mount, unit_seconds: 60 },
    ],
  });
  world.call("bom.bom.activate", { id: recipe.id, version: recipe.version });
  const point = { name: "Yüzey", kind: "attribute" };
  for (const [product, stage] of [
    [top, "incoming"],
    [table, "final"],
  ])
    save("quality.plan", { name: stage, product, stage, points: [point] });
  save("quality.plan", {
    name: "Ara",
    product: table,
    stage: "in_process",
    operation_name: "Montaj",
    points: [point],
  });
  save("equipment.equipment", {
    name: "Kalıp",
    kind: "mould",
    workcenter: cut,
    cavities: 3,
    opening_meter: 40,
    plans: [{ name: "Yağlama", meter_every: 20, start_meter: 40 }],
  });
  for (const workcenter of [cut, mount])
    save("equipment.equipment", {
      name: `Makine ${String(workcenter)}`,
      workcenter,
    });
  const reason = (kind: string) =>
    save("shopfloor.reason", { kind, name: kind }).id;
  const reasons = { scrap: reason("scrap"), downtime: reason("downtime") };
  // Two orders at work, so that a short world goes far enough to be sent and taken back.
  for (const planned_qty of [9 * ONE, 5 * ONE]) {
    const { id } = save("workorders.order", { product: table, planned_qty });
    world.call("workorders.release", { order: id, reason: "deneme" });
  }
  const [supplier, customer] = ["supplier", "customer"].map(
    (kind) => save("party.contact", { name: kind, kind }).id
  ) as [string, string];
  // The steps of the setting up are no part of the world's own Geri al.
  (engine as MfgWorld).undo.clear();
  const past: World["past"] = new Map();
  const reports = datedReports(world);
  const today = (): string => new Date(now).toISOString().slice(0, 10);
  return {
    ...world,
    today,
    past,
    reports,
    nextDay: () => {
      past.set(today(), reportsOn(world, reports, today()));
      now += DAY;
    },
    engine: engine as MfgWorld,
    top,
    screw,
    table,
    supplier,
    customer,
    reasons,
    seen: new Map(),
  };
};

const EVENTS = [
  "start",
  "good",
  "scrap",
  "pause",
  "resume",
  "down_start",
  "down_end",
  "finish",
];
const NEXT: Readonly<Record<string, readonly string[]>> = {
  running: ["good", "good", "good", "scrap", "pause", "down_start", "finish"],
  paused: ["resume", "down_end"],
};

const exec = (world: World, { draws, op }: WorldStep): unknown => {
  let at = 0;
  const draw = (below: number): number =>
    Math.floor((draws[at++] as number) * below);
  const one = (sql: string): string => {
    const rows = world.read<{ id: string }>(sql);
    return rows[draw(Math.max(rows.length, 1))]?.id ?? "yok";
  };
  const quantity = (1 + draw(9)) * ONE;
  const { answer, reasons, screw, supplier, table, top } = world;
  const order = () =>
    one("SELECT id FROM mfg_work_order WHERE deleted_at IS NULL ORDER BY id");
  const lot = () => one("SELECT id FROM stock_lot ORDER BY id");
  const why = "deneme";
  switch (op) {
    case "receive":
      return answer("stock.receipt.post", {
        contact: supplier,
        date: world.today(),
        lines: [
          {
            product: top,
            quantity: 5 * quantity,
            lotNo: `T${String(draw(4))}`,
          },
          { product: screw, quantity: 20 * quantity },
        ],
      });
    case "cancel-receipt":
      return answer("stock.receipt.cancel", {
        id: one(
          "SELECT id FROM commercialdocument_document WHERE type = 'purchase_dispatch' ORDER BY id"
        ),
        reason: why,
      });
    case "order":
      return answer("workorders.order:save", {
        product: table,
        planned_qty: quantity,
      });
    case "release":
      return answer("workorders.release", { order: order(), reason: why });
    case "issue": {
      const id = order();
      const [line] = [
        one(
          `SELECT id FROM mfg_wo_material WHERE work_order_id = '${id}' ORDER BY id`
        ),
      ];
      const isTop =
        world.read(
          "SELECT 1 FROM mfg_wo_material WHERE id = ? AND product_id = ?",
          line,
          top
        ).length > 0;
      return answer("workorders.issue", {
        order: id,
        reason: why,
        lines: [{ material: line, quantity, lot: isTop ? lot() : null }],
      });
    }
    case "event": {
      const operation = one(
        "SELECT id FROM mfg_wo_operation WHERE deleted_at IS NULL ORDER BY id"
      );
      const [state] = world.read<{ status: string }>(
        "SELECT status FROM mfg_wo_operation WHERE id = ?",
        operation
      );
      // Mostly what the station could do now, and now and then anything at all.
      const likely =
        draw(8) === 0 ? EVENTS : (NEXT[state?.status ?? ""] ?? ["start"]);
      const event = likely[draw(likely.length)] as string;
      return answer("shopfloor.event", {
        operation,
        event,
        ...(event === "good" || event === "scrap" ? { quantity } : {}),
        ...(event === "scrap" ? { reason: reasons.scrap } : {}),
        ...(event === "down_start" ? { reason: reasons.downtime } : {}),
        ...(draw(3) === 0 ? {} : { justification: why }),
      });
    }
    case "reverse-event":
      return answer("shopfloor.event.reverse", {
        event: one("SELECT id FROM mfg_operation_log ORDER BY id"),
        reason: why,
      });
    case "output":
      return answer("workorders.receiveOutput", {
        order: one(
          `SELECT o.work_order_id AS id FROM mfg_wo_operation o JOIN mfg_operation_total x ON x.operation_id = o.id
            WHERE o.seq = 2 AND x.good_qty > 0 ORDER BY o.id`
        ),
        quantity: (1 + draw(3)) * ONE,
      });
    case "reverse-posting":
      return answer("workorders.posting.reverse", {
        posting: one("SELECT id FROM mfg_posting ORDER BY id"),
        reason: why,
      });
    case "finish":
      return answer(
        `workorders.${["close", "close", "reopen", "reopen", "cancel"][draw(5)] as string}`,
        { order: order(), reason: why }
      );
    case "control": {
      const inspection = one(
        "SELECT id FROM mfg_inspection WHERE result = 'pending' AND deleted_at IS NULL ORDER BY id"
      );
      return answer("quality.inspection.complete", {
        inspection,
        readings: [{ point: 1, sample: 1, ok: draw(3) > 0 }],
      });
    }
    case "decide":
      return answer("quality.nonconformity.decide", {
        nonconformity: one(
          "SELECT id FROM mfg_nonconformity WHERE status <> 'closed' OR code LIKE '%1' ORDER BY id"
        ),
        decision: ["accept", "rework", "scrap", "return_to_supplier"][draw(4)],
        note: why,
        ...(draw(2) === 0 ? {} : { quantity }),
        ...(draw(4) === 0 ? { lotState: "released" } : {}),
      });
    case "withdraw":
      return answer("quality.nonconformity.withdraw", {
        nonconformity: one(
          "SELECT id FROM mfg_nonconformity WHERE status <> 'open' ORDER BY id"
        ),
        reason: why,
      });
    case "state":
      return answer("stock.lot.setState", {
        lot: lot(),
        state: ["released", "quarantine", "blocked"][draw(3)],
        note: why,
      });
    case "ship":
      return answer("orders.shipment.post", {
        contact: world.customer,
        date: world.today(),
        lines: [
          {
            product: table,
            quantity: (1 + draw(3)) * ONE,
            lot: one(
              `SELECT id FROM stock_lot WHERE product_id = '${table}' ORDER BY status DESC, id`
            ),
          },
        ],
      });
    case "cancel-shipment":
      return answer("orders.shipment.cancel", {
        shipment: one(
          "SELECT id FROM commercialdocument_document WHERE type = 'sales_dispatch' ORDER BY id"
        ),
        reason: why,
      });
    case "service":
      return answer("equipment.maintenance.complete", {
        plan: one("SELECT id FROM asset_plan_rule ORDER BY id"),
        doneOn: world.today(),
        work: why,
      });
    case "fault":
      return answer("equipment.breakdown:save", {
        equipment: one("SELECT id FROM mfg_equipment ORDER BY id"),
        description: why,
      });
    case "fix":
      return answer("equipment.breakdown.fix", {
        breakdown: one("SELECT id FROM mfg_breakdown ORDER BY id"),
        work: why,
      });
    case "next-day":
      return world.nextDay();
    default:
      return answer("core.undo");
  }
};
/** What is taken back is as if it never was, on the days gone by too. */
const TAKES_BACK: ReadonlySet<string> = new Set([
  "cancel-receipt",
  "cancel-shipment",
  "finish",
  "reverse-event",
  "reverse-posting",
  "undo",
  "withdraw",
]);
const step = (world: World, taken: WorldStep): unknown => {
  const answer = exec(world, taken);
  if (TAKES_BACK.has(taken.op))
    for (const day of world.past.keys())
      world.past.set(day, reportsOn(world, world.reports, day));
  return answer;
};

/** No row a query finds: each is a broken promise. */
const none =
  (sql: string) =>
  (world: World): string | null => {
    const rows = world.read(sql);
    return rows.length === 0 ? null : JSON.stringify(rows[0]);
  };

const STANDS =
  "g.reverses_id IS NULL AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = g.id)";
const INVARIANTS: Readonly<Record<string, (world: World) => string | null>> = {
  "6: the ledger and the balance agree": none(
    `SELECT * FROM (SELECT variant_id, warehouse_id, IFNULL(lot_id, '') AS lot, SUM(direction * quantity) AS n
        FROM stock_movement GROUP BY 1, 2, 3) m
      LEFT JOIN stock_balance b ON b.variant_id = m.variant_id AND b.warehouse_id = m.warehouse_id
        AND b.lot_key = m.lot WHERE IFNULL(b.quantity, 0) <> m.n`
  ),
  "5: goods with lots never move without one": none(
    `SELECT m.id FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id
      JOIN product_product p ON p.id = v.product_id WHERE p.name <> 'Vida' AND m.lot_id IS NULL`
  ),
  "3: an order receives no more than its last operation made": none(
    `SELECT t.code FROM mfg_work_order t WHERE (SELECT IFNULL(SUM(m.direction * m.quantity), 0) FROM stock_movement m
        JOIN mfg_posting x ON x.id = m.source_id WHERE x.work_order_id = t.id AND x.kind = 'output')
      > (SELECT IFNULL(SUM(g.qty), 0) FROM mfg_operation_log g JOIN mfg_wo_operation o ON o.id = g.operation_id
        WHERE o.work_order_id = t.id AND o.seq = 2 AND g.event = 'good' AND ${STANDS})`
  ),
  "8: the totals are the ledger's": none(
    `SELECT o.id FROM mfg_wo_operation o LEFT JOIN mfg_operation_total x ON x.operation_id = o.id
      WHERE IFNULL(x.good_qty, 0) <> (SELECT IFNULL(SUM(g.qty), 0) FROM mfg_operation_log g
          WHERE g.operation_id = o.id AND g.event = 'good' AND ${STANDS})
        OR IFNULL(x.scrap_qty, 0) <> (SELECT IFNULL(SUM(g.qty), 0) FROM mfg_operation_log g
          WHERE g.operation_id = o.id AND g.event = 'scrap' AND ${STANDS})`
  ),
  "8: a ledger's line never changes": (world) => {
    for (const row of world.read<{ id: string }>(
      "SELECT id, event, at, qty, operation_id FROM mfg_operation_log"
    )) {
      const text = JSON.stringify(row);
      const before = world.seen.get(row.id);
      if (before !== undefined && before !== text) return text;
      world.seen.set(row.id, text);
    }
    return null;
  },
  "9: a control that failed opened a nonconformity": none(
    `SELECT i.code FROM mfg_inspection i WHERE i.result = 'failed' AND i.deleted_at IS NULL
      AND i.source_type <> 'mfg.nonconformity' AND NOT EXISTS (SELECT 1 FROM mfg_nonconformity n
        WHERE n.inspection_id = i.id OR (n.lot_id = i.lot_id AND n.updated_at >= i.completed_at))`
  ),
  "9: a control's result is what its samples say": none(
    `SELECT i.code FROM mfg_inspection i JOIN mfg_inspection_value v ON v.inspection_id = i.id
      WHERE (i.result = 'passed' AND v.is_ok IS NOT 1) OR (i.result = 'failed' AND v.is_ok IS NOT 0)`
  ),
  "10 and 15: a lot that waits for a control or a decision is not free": none(
    `SELECT l.lot_no FROM stock_lot l WHERE l.status NOT IN ('quarantine', 'blocked') AND
      (EXISTS (SELECT 1 FROM mfg_inspection i WHERE i.lot_id = l.id AND i.result = 'pending' AND i.deleted_at IS NULL)
        OR EXISTS (SELECT 1 FROM mfg_nonconformity n WHERE n.lot_id = l.id AND n.status <> 'closed'
          AND n.deleted_at IS NULL))`
  ),
  "10: a decision that takes goods out took exactly those": none(
    `SELECT n.code FROM mfg_nonconformity n WHERE n.lot_id IS NOT NULL AND n.status = 'closed'
      AND n.decision IN ('scrap', 'return_to_supplier') AND n.qty <> -(SELECT IFNULL(SUM(m.direction * m.quantity), 0)
        FROM stock_movement m JOIN stock_warehouse w ON w.id = m.warehouse_id AND w.kind <> 'virtual'
        WHERE m.source_id IN (n.id, n.return_document_id))`
  ),
  "12: a mould wore by what its station made": none(
    `SELECT e.id FROM mfg_equipment e WHERE e.kind = 'mould' AND
      (SELECT IFNULL(SUM(u.strokes), 0) FROM mfg_equipment_usage u WHERE u.equipment_id = e.id) <>
      (SELECT IFNULL(SUM((g.qty + 29999) / 30000), 0) FROM mfg_operation_log g JOIN mfg_wo_operation o
        ON o.id = g.operation_id WHERE o.workcenter_id = e.workcenter_id AND g.event IN ('good', 'scrap') AND ${STANDS})`
  ),
  "12: a machine ran as long as its station": none(
    `SELECT e.id FROM mfg_equipment e WHERE e.kind = 'machine' AND
      (SELECT IFNULL(SUM(u.run_min), 0) FROM mfg_equipment_usage u WHERE u.equipment_id = e.id) <>
      (SELECT IFNULL(SUM(x.run_min), 0) FROM mfg_operation_total x JOIN mfg_wo_operation o
        ON o.id = x.operation_id WHERE o.workcenter_id = e.workcenter_id)`
  ),
  "12: the object's own reading never runs ahead of the counter": none(
    `SELECT e.id FROM mfg_equipment e JOIN asset_meter_reading r ON r.object_id = e.object_id AND r.kind = 'reading' AND r.voided_by IS NULL
      WHERE r.value > e.opening_meter + (SELECT CASE e.kind WHEN 'machine' THEN IFNULL(SUM(u.run_min), 0) / 60
        ELSE IFNULL(SUM(u.strokes), 0) END FROM mfg_equipment_usage u WHERE u.equipment_id = e.id)`
  ),
  "13: an equipment is faulty while a fault of it is open": none(
    `SELECT e.id FROM mfg_equipment e JOIN asset_object o ON o.id = e.object_id WHERE (o.status = 'faulty') <>
      EXISTS (SELECT 1 FROM mfg_breakdown b WHERE b.equipment_id = e.id AND b.fixed_at IS NULL AND b.deleted_at IS NULL)`
  ),
  "a past day's report knows nothing of the days after it": (world) => {
    for (const [day, before] of world.past)
      for (const [id, rows] of Object.entries(
        reportsOn(world, world.reports, day)
      ))
        if (rows !== before[id])
          return `${id} of ${day}: ${before[id] ?? ""} → ${rows}`;
    return null;
  },
  "the journal's chain holds": ({ engine }) =>
    engine.data.journal.verify().ok ? null : "journal",
};
const invariants = Object.entries(INVARIANTS).map(([name, check]) => ({
  name,
  check,
})) as unknown as Invariant<World>[];

const OPS = [
  "receive",
  "receive",
  "cancel-receipt",
  "order",
  "release",
  "release",
  "issue",
  "issue",
  "event",
  "event",
  "event",
  "event",
  "event",
  "event",
  "reverse-event",
  "output",
  "output",
  "output",
  "reverse-posting",
  "finish",
  "control",
  "control",
  "control",
  "decide",
  "decide",
  "withdraw",
  "state",
  "ship",
  "ship",
  "ship",
  "cancel-shipment",
  "service",
  "fault",
  "fix",
  "next-day",
  "undo",
] as const;

it("keeps its promises in random worlds (S14)", { timeout: 120_000 }, () => {
  const seeds = Array.from(
    { length: Number(process.env["WORLDS"] ?? 12) },
    (_, index) => index + 1
  );
  expect(
    checkWorlds({
      seeds,
      length: 90,
      ops: OPS,
      run: (steps, log) =>
        runWorld<World>({
          steps,
          setup,
          exec: step,
          invariants,
          teardown: (world) => world.close(),
          ...(log === undefined ? {} : { log }),
        }),
    })
  ).toEqual([]);
});
