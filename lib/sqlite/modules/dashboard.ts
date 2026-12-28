import {
  BAR_LISTS,
  comingDays,
  dueOrders,
} from "@handijitcom/engine-manufacturing-and-erp";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { reportOutput } from "@handijitcom/report/print";
import {
  createReportOperations,
  registerReportFunctions,
} from "@handijitcom/report/sqlite";

import type { Equipment } from "../equipment";
import { IN } from "../kit";
import type { OrderCost } from "../production/costs";
import type { OrderRow } from "../production/orders";
import { createReports, REPORT_GROUPS } from "../reports";
import { countedEvent, EVENT_TURN } from "../reports/taken-back";
import type { MfgWorld } from "../world";

const DAY = 86_400_000;
/** How many of each list Bugün names. */
const NAMED = 5;

/** What waits, each as a list the program has and the filters that open it: the count is the list's. */
const waitingOn = (today: string) =>
  ({
    lateOrders: ["workorders.order", BAR_LISTS.late.filters],
    dueOrders: ["workorders.order", dueOrders(today)],
    shortOrders: ["workorders.order", BAR_LISTS.short.filters],
    inspections: ["quality.inspection", { result: ["pending"] }],
    nonconformities: ["quality.nonconformity", { status: ["open"] }],
    lateActions: ["quality.action", { late: true }],
    dueMaintenance: ["equipment.equipment", { state: ["due", "upcoming"] }],
    faulty: ["equipment.equipment", { state: ["faulty"] }],
    lateOutsourcing: ["outsourcing.job", { late: true }],
    quarantined: ["stock.lot", { state: ["quarantine"] }],
    expired: ["stock.lot", { expired: true }],
    expiring: [
      "stock.lot",
      {
        expires: comingDays(today),
        state: ["released", "quarantine", "blocked"],
      },
    ],
  }) as const;

type ListAnswer = {
  readonly rows: readonly Readonly<Record<string, unknown>>[];
  readonly total: number;
};

/** `dashboard`: Bugün, and Raporlar: each report as a page, a printout and an Excel file. */
const dashboardModule = (
  world: MfgWorld,
  parts: {
    readonly equipment: Equipment;
    readonly orderCost: (order: OrderRow) => OrderCost;
  }
): OperationTable => {
  const { clock, db, operations, ops, outputs, program, read } = world;
  registerReportFunctions(db.raw);
  const definitions = createReports(world, parts);
  const reports = createReportOperations({
    db: db.raw,
    definitions: () => definitions,
    groups: REPORT_GROUPS,
    isModuleOn: program.isModuleOn,
    today: clock.today,
    now: clock.now,
  });
  outputs.register(reportOutput(reports));
  return operationTable(operations, "dashboard", {
    ...reports.operations,
    /** What the bottom bar says: as many as the list it opens has. */
    "dashboard.bar": operation({
      input: IN.noInput,
      run: () =>
        Object.fromEntries(
          Object.entries(BAR_LISTS).map(([id, { filters, record }]) => [
            id,
            (
              ops[`${record.channel}:list`]?.({
                filters,
                limit: 1,
              }) as ListAnswer
            ).total,
          ])
        ),
    }),
    "dashboard.today": operation({
      input: IN.noInput,
      run: () => {
        const today = clock.today();
        const from = Date.parse(`${today}T00:00:00+03:00`);
        return {
          /** What came off the last operations today, less what of an earlier day was taken back. */
          produced: read.all(
            `SELECT p.id AS product, p.name, u.symbol AS unit, SUM(${EVENT_TURN} * g.qty) AS quantity
              FROM mfg_operation_log g JOIN mfg_wo_operation o ON o.id = g.operation_id
              JOIN mfg_work_order t ON t.id = o.work_order_id JOIN product_product p ON p.id = t.product_id
              JOIN product_unit u ON u.id = p.base_unit_id
              WHERE g.event = 'good' AND g.at >= ? AND g.at < ? AND ${countedEvent("g")}
                AND NOT EXISTS (SELECT 1 FROM mfg_wo_operation n
                  WHERE n.work_order_id = t.id AND n.seq > o.seq AND n.deleted_at IS NULL)
              GROUP BY p.id HAVING quantity <> 0 ORDER BY quantity DESC, p.name_sort`,
            new Date(from).toISOString(),
            new Date(from + DAY).toISOString()
          ),
          waiting: Object.entries(waitingOn(today)).flatMap(
            ([kind, [channel, filters]]) => {
              if (!program.isModuleOn(channel.split(".")[0] as string))
                return [];
              const { rows, total } = ops[`${channel}:list`]?.({
                filters,
                limit: NAMED,
              }) as ListAnswer;
              return total === 0
                ? []
                : [{ kind, channel, filters, total, rows }];
            }
          ),
        };
      },
    }),
  });
};

export { dashboardModule };
