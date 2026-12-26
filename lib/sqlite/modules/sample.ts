import { moduleTables, sampleOps } from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SampleKeepOptions,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { MFG_MIGRATION_CHAIN } from "../chain";
import type { Equipment } from "../equipment";
import type { MfgWorld } from "../world";

/** What a record of the engine's own is whole with, when the workshop's own work stands on it. */
const PARTS: NonNullable<SampleKeepOptions["parts"]> = [
  // An order is read by what was made for it and what was shipped from it.
  ["mfg_work_order", "order_document_id"],
  ["mfg_work_order", "order_line_id"],
  ["commercialdocument_line", "source_line_id"],
  ["mfg_outsource", "operation_id"],
  ["mfg_wo_material", "work_order_id"],
  ["mfg_wo_operation", "work_order_id"],
  ["mfg_posting", "work_order_id"],
  ["mfg_reopening", "work_order_id"],
  ["mfg_operation_log", "operation_id"],
  ["mfg_operation_total", "operation_id"],
  ["mfg_lot_decision", "lot_id"],
  ["mfg_package_line", "package_id"],
  ["mfg_control_point", "plan_id"],
  ["mfg_inspection_value", "inspection_id"],
  ["mfg_equipment", "object_id"],
];

/** `sample`: the sector's sample through the engine's own operations, removed row by row. */
const sampleModule = (
  { clock, data, operations, ops, stock, undo }: MfgWorld,
  script: SampleScript,
  { equipment }: { readonly equipment: Equipment }
): OperationTable =>
  sampleOps(operations, {
    data,
    script,
    ops,
    registry: moduleTables(MFG_MIGRATION_CHAIN),
    clock,
    undo,
    keep: { parts: PARTS },
    // The stock's balances have no mark of their own: they are counted again from what stays.
    afterClear: ({ keptIds, rowIds }) => {
      stock.rebuild([
        ...rowIds("product_variant"),
        ...keptIds("product_variant"),
      ] as never);
      // The work a machine wore by went with its orders.
      equipment.settle(keptIds("mfg_equipment"));
    },
  });

export { sampleModule };
