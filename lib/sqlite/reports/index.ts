import type { ReportDefinition, ReportGroup } from "@handijitcom/report";

import type { Equipment, EquipmentRow } from "../equipment";
import type { OrderCost } from "../production/costs";
import type { OrderRow } from "../production/orders";
import type { MfgWorld } from "../world";
import { orderReports } from "./orders";
import { PRODUCTION_REPORTS } from "./production";
import { qualityReports } from "./quality";
import { stockReports } from "./stock";

/** Raporlar's headings: the modules that have reports, in order. */
const REPORT_GROUPS: readonly ReportGroup[] = Object.freeze([
  { id: "shopfloor", label: "Üretim" },
  { id: "orders", label: "Sipariş" },
  { id: "costing", label: "Maliyet" },
  { id: "stock", label: "Stok ve lot" },
  { id: "quality", label: "Kalite" },
  { id: "equipment", label: "Bakım" },
]);
/** Where a service plan stands, as Bakım says it. */
const PLAN_STATUS: Readonly<Record<string, string>> = Object.freeze({
  overdue: "Gecikti",
  due: "Zamanı geldi",
  upcoming: "Yaklaşıyor",
  ok: "Zamanı var",
});

/** The engine's reports (Raporlar): the screen, printout and Excel of each come from it. */
const createReports = (
  {
    clock,
    ops,
    read,
    store,
  }: Pick<MfgWorld, "clock" | "ops" | "read" | "store">,
  {
    equipment,
    orderCost,
  }: {
    readonly equipment: Equipment;
    readonly orderCost: (order: OrderRow) => OrderCost;
  }
): readonly ReportDefinition[] => {
  const orders = store<OrderRow>("work_order");
  const answers = {
    today: clock.today,
    needs: () =>
      (
        ops["purchasing.needs"] as (input: object) => {
          readonly value: unknown;
        }
      )({}).value,
    openCosts: () =>
      Object.fromEntries(
        orders
          .list({ where: "status IN ('in_progress', 'completed')" })
          .map((order) => [order.id, orderCost(order)])
      ),
    servicePlans: () =>
      read
        .all<EquipmentRow & { name: string; station: string }>(
          `SELECT e.*, o.name, IFNULL(w.name, '') AS station FROM mfg_equipment e
            JOIN asset_object o ON o.id = e.object_id LEFT JOIN mfg_workcenter w ON w.id = e.workcenter_id
            WHERE e.deleted_at IS NULL AND o.status <> 'inactive'`
        )
        .flatMap((row) =>
          equipment.plansOf(row).map(({ plan, status }) => ({
            plan: plan.id,
            equipmentName: row.name,
            workcenterName: row.station,
            name: plan.name,
            lastOn: plan.state.lastDoneOn,
            nextOn: plan.state.dueOn,
            meter: equipment.meterOf(row),
            nextMeter: plan.state.nextMeter,
            statusName: PLAN_STATUS[status],
          }))
        ),
  };
  return [
    ...PRODUCTION_REPORTS,
    ...orderReports(answers),
    ...stockReports(answers),
    ...qualityReports(answers),
  ];
};

export { createReports, REPORT_GROUPS };
