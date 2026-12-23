import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Costing } from "../costing";
import { IN } from "../kit";
import type { OrderCost } from "../production/costs";
import type { OrderRow, Production } from "../production/orders";
import type { MfgWorld } from "../world";

/** `costing`: what a product should cost, and what its orders did. */
const costingModule = (
  { headOf, operations, read }: MfgWorld,
  {
    costing,
    orderCost,
    production,
  }: {
    readonly costing: Costing;
    readonly orderCost: (order: OrderRow) => OrderCost;
    readonly production: Production;
  }
): OperationTable =>
  operationTable(operations, "costing", {
    "costing.standard.recompute": operation({
      input: IN.noInput,
      write: true,
      run: () => ({ count: costing.keepStandards() }),
    }),
    "costing.product": operation({
      input: z.object({ product: IN.id }),
      run: ({ product }) => {
        const head = headOf(product);
        const last = read.one<{ id: string }>(
          `SELECT id FROM mfg_work_order WHERE product_id = ? AND deleted_at IS NULL
            AND status IN ('completed', 'closed') ORDER BY code DESC LIMIT 1`,
          product
        );
        const order = last === undefined ? null : production.order(last.id);
        return {
          price: costing.priceOf(head),
          standard: costing.standardOf(product),
          lastOrder:
            order === null
              ? null
              : { id: order.id, code: order.code, ...orderCost(order) },
        };
      },
    }),
    "costing.workOrder": operation({
      input: z.object({ order: IN.id }),
      run: ({ order }) => orderCost(production.order(order)),
    }),
  });

export { costingModule };
