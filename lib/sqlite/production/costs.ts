import { mulDiv } from "@handijitcom/decimal";

import { timeCost } from "../costing";
import type { Cost, Costing } from "../costing";
import { ONE } from "../recipes";
import type { MfgWorld } from "../world";
import type { OrderRow, Production } from "./orders";

/** `Price4` in one kuruş. */
const PER_KURUS = 100;

/** What an order cost against what its recipe says, in `Price4`. */
type OrderCost = {
  /** The good quantity both are of. */
  readonly good: number;
  readonly actual: Cost;
  readonly standard: Cost;
  /** Actual less standard: above zero, it cost more. */
  readonly difference: Cost;
  /** The actual cost of one; null while there is none. */
  readonly unit: number | null;
};

const each = (
  a: Cost,
  b: Cost,
  work: (a: number, b: number) => number
): Cost => ({
  material: work(a.material, b.material),
  conversion: work(a.conversion, b.conversion),
  overhead: work(a.overhead, b.overhead),
  total: work(a.total, b.total),
});

/** An order's cost: the material it took, the time its operations ran, what firms were paid. */
const createOrderCosts =
  (
    { read }: Pick<MfgWorld, "read">,
    {
      costing,
      production,
    }: { readonly costing: Costing; readonly production: Production }
  ): ((order: OrderRow) => OrderCost) =>
  (order) => {
    let material = 0;
    for (const { cost } of production.issuedOf([order.id]).values())
      material += cost;
    let conversion = 0;
    for (const row of production.operationsOf(order.id))
      conversion += timeCost(
        production.totalsOf(row.id).runMinutes * 60,
        row.hourly_rate
      );
    for (const { price, quantity } of read.all<{
      quantity: number;
      price: number;
    }>(
      `SELECT g.qty AS quantity, j.unit_price AS price FROM mfg_operation_log g
        JOIN mfg_outsource j ON j.id = g.outsource_id JOIN mfg_wo_operation o ON o.id = g.operation_id
        WHERE o.work_order_id = ? AND j.unit_price IS NOT NULL AND g.reverses_id IS NULL
          AND NOT EXISTS (SELECT 1 FROM mfg_operation_log r WHERE r.reverses_id = g.id)`,
      order.id
    ))
      conversion += mulDiv(quantity, price * PER_KURUS, ONE);
    const actual = costing.withOverhead(material, conversion);
    const good = production.goodOf(order.id);
    const unit = costing.recipeCostOf(order.bom_revision_id);
    const standard = each(unit, unit, (amount) => mulDiv(amount, good, ONE));
    return {
      good,
      actual,
      standard,
      difference: each(actual, standard, (a, b) => a - b),
      unit: good === 0 ? null : mulDiv(actual.total, ONE, good),
    };
  };

export type { OrderCost };
export { createOrderCosts };
