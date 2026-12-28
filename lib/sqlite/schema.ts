import { column, defineSchema } from "@handijitcom/engine-kit/sqlite";
import type { SchemaTable } from "@handijitcom/engine-kit/sqlite";
import {
  ACTION_STATUSES,
  CONTROL_KINDS,
  CONTROL_STAGES,
  EQUIPMENT_KINDS,
  EVENT_SOURCES,
  INSPECTION_RESULTS,
  LOT_STATES,
  NONCONFORMITY_DECISIONS,
  NONCONFORMITY_ORIGINS,
  NONCONFORMITY_STATUSES,
  OPERATION_EVENTS,
  OPERATION_STATUSES,
  OUTSOURCE_STATUSES,
  PACKAGE_KINDS,
  PACKAGE_STATUSES,
  POSTING_KINDS,
  REASON_KINDS,
  WORK_ORDER_STATUSES,
} from "@handijitcom/engine-manufacturing-and-erp";

import { wordsOf } from "./kit";

/** The engine's catalog short name and its tables' prefix (engine document section 1). */
const ENGINE = Object.freeze({ name: "mfg", prefix: "mfg_" });

const {
  anyId,
  choice,
  day,
  flag,
  instant,
  key,
  object,
  optionalChoice,
  optionalDay,
  optionalId,
  optionalInstant,
  optionalRef,
  optionalScaled,
  optionalSigned,
  optionalWhole,
  quantity,
  ref,
  required,
  scaled,
  sortText,
  text,
  whole,
} = column;

/** A quantity a line of the ledger may leave out. */
const optionalQuantity = {
  sql: "INTEGER CHECK ($ > 0)",
  spec: { type: "integer", scale: "qty4", nullable: true },
} as const;
const optionalFlag = {
  sql: "INTEGER CHECK ($ IN (0,1))",
  spec: { type: "boolean", nullable: true },
} as const;

/**
 * Section 3.1's tables in its order, by the module that writes them, as the first migration step.
 * The engine is published with it: every change is a new step.
 */
const TABLES = {
  // bom
  workcenter: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      hourly_rate: scaled("kurus"),
      // Written by older releases; no form asks it and nothing reads it.
      daily_minutes: whole("$ BETWEEN 1 AND 1440", 480),
      is_outsource: flag(),
      active: flag(true),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
  },
  // workorders
  work_order: {
    columns: {
      code: required,
      code_key: key("code"),
      product_id: ref("product_product"),
      bom_revision_id: ref("manufacturing_recipe"),
      planned_qty: quantity,
      due_on: optionalDay,
      priority: whole("$ BETWEEN 0 AND 9", 0),
      order_document_id: optionalRef("commercialdocument_document"),
      order_line_id: optionalRef("commercialdocument_line"),
      output_lot_id: optionalRef("stock_lot"),
      output_warehouse_id: optionalRef("stock_warehouse"),
      status: choice(WORK_ORDER_STATUSES, "draft"),
      // Why it was released though a material was short.
      release_note: text,
      released_at: optionalInstant,
      closed_at: optionalInstant,
      // What it cost, frozen when it is closed.
      cost_json: object,
      note: text,
    },
    search: ["code", "note"],
    unique: [["code_key"]],
    index: [
      ["status", "due_on"],
      ["order_document_id"],
      ["order_line_id"],
      ["product_id"],
      ["bom_revision_id"],
      ["output_lot_id"],
    ],
    // The search reads every order's words: from here, not from the wide rows.
    raw: [
      "CREATE INDEX $_search_idx ON $ (product_id, search) WHERE deleted_at IS NULL",
    ],
  },
  wo_material: {
    columns: {
      work_order_id: ref("mfg_work_order"),
      product_id: ref("product_product"),
      operation_seq: optionalWhole("$ >= 1"),
      required_qty: quantity,
    },
    unique: [["work_order_id", "product_id", "IFNULL(operation_seq, 0)"]],
    index: [["product_id"]],
  },
  wo_operation: {
    columns: {
      work_order_id: ref("mfg_work_order"),
      seq: whole("$ >= 1"),
      name: required,
      workcenter_id: ref("mfg_workcenter"),
      setup_min: whole("$ >= 0", 0),
      unit_sec: whole("$ >= 0", 0),
      // The station's rate on the day of the release.
      hourly_rate: scaled("kurus"),
      is_outsource: flag(),
      queue_order: optionalWhole(),
      status: choice(OPERATION_STATUSES, "waiting"),
    },
    unique: [["work_order_id", "seq"]],
    index: [
      ["workcenter_id", "status", "queue_order"],
      // What was written on an order is read with the operations a withdrawal took away.
      ["work_order_id"],
    ],
  },
  // What one issue of materials, or one entry of finished goods, moved: the movements name it as
  // their source, an issue's line its material. The family tree of a lot is read through it.
  posting: {
    columns: {
      work_order_id: ref("mfg_work_order"),
      kind: choice(POSTING_KINDS),
      at: instant,
      note: text,
      // The entry of goods whose materials without a lot this issue took by itself.
      output_id: optionalRef("mfg_posting"),
      reversed_at: optionalInstant,
      reverse_reason: text,
    },
    index: [["work_order_id", "at"], ["at"], ["output_id"]],
    checks: ["(reversed_at IS NULL) = (reverse_reason = '')"],
  },
  // shopfloor
  reason: {
    columns: {
      kind: choice(REASON_KINDS),
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      planned: flag(),
    },
    search: ["code", "name"],
    unique: [["kind", "code_key"]],
  },
  // outsourcing
  outsource: {
    columns: {
      code: required,
      code_key: key("code"),
      operation_id: ref("mfg_wo_operation"),
      vendor_id: ref("party_account"),
      sent_qty: quantity,
      sent_on: day,
      expected_on: optionalDay,
      returned_on: optionalDay,
      unit_price: optionalScaled("kurus"),
      // The sevk irsaliyesi the goods left with: the printed slip is not one.
      dispatch_no: text,
      status: choice(OUTSOURCE_STATUSES, "sent"),
      note: text,
    },
    search: ["code", "note", "dispatch_no"],
    unique: [["code_key"]],
    index: [["status", "expected_on"], ["operation_id"], ["vendor_id"]],
  },
  operation_log: {
    class: "ledger",
    columns: {
      operation_id: ref("mfg_wo_operation"),
      event: choice(OPERATION_EVENTS),
      at: instant,
      qty: optionalQuantity,
      reason_id: optionalRef("mfg_reason"),
      justification: text,
      employee_id: optionalRef("employee_staff"),
      source: choice(EVENT_SOURCES),
      outsource_id: optionalRef("mfg_outsource"),
      reverses_id: optionalRef("mfg_operation_log"),
    },
    checks: ["(source = 'outsource') = (outsource_id IS NOT NULL)"],
    raw: [
      "CREATE UNIQUE INDEX $_reverses_idx ON $ (reverses_id) WHERE reverses_id IS NOT NULL",
    ],
    index: [["operation_id", "at"], ["at"], ["employee_id"], ["outsource_id"]],
  },
  operation_total: {
    class: "derived",
    columns: {
      operation_id: anyId,
      good_qty: scaled("qty4"),
      scrap_qty: scaled("qty4"),
      run_min: whole(),
      down_min: whole(),
    },
    key: ["operation_id"],
  },
  // stock
  lot_decision: {
    class: "ledger",
    columns: {
      lot_id: ref("stock_lot"),
      at: instant,
      from_status: required,
      to_status: choice(LOT_STATES),
      note: text,
      source_type: { sql: "TEXT", spec: { type: "text", nullable: true } },
      source_id: optionalId,
    },
    checks: ["to_status <> 'blocked' OR note <> ''"],
    index: [["lot_id", "at"]],
  },
  // trace
  package: {
    columns: {
      code: required,
      code_key: key("code"),
      kind: choice(PACKAGE_KINDS),
      parent_id: optionalRef("mfg_package"),
      status: choice(PACKAGE_STATUSES, "open"),
      shipment_document_id: optionalRef("commercialdocument_document"),
    },
    search: ["code"],
    unique: [["code_key"]],
    index: [["status"], ["parent_id"], ["shipment_document_id"]],
  },
  package_line: {
    columns: {
      package_id: ref("mfg_package"),
      product_id: ref("product_product"),
      lot_id: optionalRef("stock_lot"),
      qty: quantity,
    },
    unique: [["package_id", "product_id", "IFNULL(lot_id, '')"]],
    index: [["lot_id"]],
  },
  recall: {
    columns: {
      code: required,
      code_key: key("code"),
      origin_lot_id: ref("stock_lot"),
      reason: required,
      opened_at: instant,
      result_json: object,
      closed_at: optionalInstant,
      resolution: text,
    },
    search: ["code", "reason"],
    unique: [["code_key"]],
    index: [["origin_lot_id"]],
    checks: ["closed_at IS NULL OR resolution <> ''"],
  },
  // costing
  standard_cost: {
    class: "derived",
    columns: {
      product_id: anyId,
      material: scaled("price4"),
      conversion: scaled("price4"),
      overhead: scaled("price4"),
      total: scaled("price4"),
      bom_revision_id: anyId,
      computed_at: instant,
    },
    key: ["product_id"],
  },
  // quality
  control_plan: {
    columns: {
      code: required,
      code_key: key("code"),
      name: required,
      name_sort: sortText,
      stage: choice(CONTROL_STAGES),
      product_id: ref("product_product"),
      operation_name: text,
      sample_count: whole("$ BETWEEN 1 AND 200", 1),
      active: flag(true),
    },
    search: ["code", "name"],
    unique: [["code_key"]],
    checks: ["(stage = 'in_process') = (operation_name <> '')"],
    raw: [
      "CREATE UNIQUE INDEX $_active_idx ON $ (product_id, stage, operation_name) WHERE active = 1 AND deleted_at IS NULL",
    ],
  },
  control_point: {
    columns: {
      plan_id: ref("mfg_control_plan"),
      sort_order: whole("$ >= 1"),
      name: required,
      kind: choice(CONTROL_KINDS),
      unit: text,
      lower_limit: optionalSigned("qty4"),
      upper_limit: optionalSigned("qty4"),
    },
    unique: [["plan_id", "sort_order"]],
    checks: [
      "kind = 'attribute' OR lower_limit IS NOT NULL OR upper_limit IS NOT NULL",
      "lower_limit IS NULL OR upper_limit IS NULL OR lower_limit <= upper_limit",
    ],
  },
  inspection: {
    columns: {
      code: required,
      code_key: key("code"),
      plan_id: ref("mfg_control_plan"),
      lot_id: optionalRef("stock_lot"),
      source_type: required,
      source_id: anyId,
      inspector_id: optionalRef("employee_staff"),
      opened_at: instant,
      result: choice(INSPECTION_RESULTS, "pending"),
      completed_at: optionalInstant,
      note: text,
    },
    search: ["code", "note"],
    unique: [["code_key"]],
    index: [
      ["result", "opened_at"],
      ["lot_id"],
      ["source_type", "source_id"],
      ["plan_id"],
    ],
    checks: ["(result = 'pending') = (completed_at IS NULL)"],
  },
  inspection_value: {
    columns: {
      inspection_id: ref("mfg_inspection"),
      point_name: required,
      kind: choice(CONTROL_KINDS),
      unit: text,
      lower_limit: optionalSigned("qty4"),
      upper_limit: optionalSigned("qty4"),
      sort_order: whole("$ >= 1"),
      sample_no: whole("$ >= 1"),
      value: optionalSigned("qty4"),
      is_ok: optionalFlag,
      completed_at: optionalInstant,
    },
    unique: [["inspection_id", "sort_order", "sample_no"]],
  },
  nonconformity: {
    columns: {
      code: required,
      code_key: key("code"),
      origin: choice(NONCONFORMITY_ORIGINS),
      inspection_id: optionalRef("mfg_inspection"),
      product_id: ref("product_product"),
      lot_id: optionalRef("stock_lot"),
      work_order_id: optionalRef("mfg_work_order"),
      account_id: optionalRef("party_account"),
      qty: quantity,
      description: required,
      opened_at: instant,
      decision: optionalChoice(NONCONFORMITY_DECISIONS),
      decision_note: text,
      decided_at: optionalInstant,
      // The paper the goods went back to their supplier with.
      return_document_id: optionalRef("commercialdocument_document"),
      status: choice(NONCONFORMITY_STATUSES, "open"),
    },
    search: ["code", "description"],
    unique: [["code_key"]],
    index: [
      ["status", "opened_at"],
      ["lot_id"],
      ["inspection_id"],
      ["product_id"],
      ["account_id"],
      ["work_order_id"],
      ["return_document_id"],
    ],
    checks: ["(status = 'open') = (decision IS NULL)"],
  },
  corrective_action: {
    columns: {
      code: required,
      code_key: key("code"),
      nonconformity_id: optionalRef("mfg_nonconformity"),
      subject: required,
      cause: text,
      action: text,
      owner_id: ref("employee_staff"),
      due_on: day,
      done_on: optionalDay,
      check_note: text,
      is_effective: optionalFlag,
      checked_on: optionalDay,
      closed_at: optionalInstant,
      status: choice(ACTION_STATUSES, "open"),
    },
    search: ["code", "subject"],
    unique: [["code_key"]],
    index: [["status", "due_on"], ["nonconformity_id"], ["owner_id"]],
    checks: [
      "status = 'open' OR (cause <> '' AND action <> '' AND done_on IS NOT NULL)",
      "status <> 'closed' OR (is_effective = 1 AND checked_on IS NOT NULL AND closed_at IS NOT NULL)",
    ],
  },
  // equipment
  equipment: {
    columns: {
      object_id: ref("asset_object"),
      kind: choice(EQUIPMENT_KINDS),
      workcenter_id: optionalRef("mfg_workcenter"),
      cavities: whole("$ >= 1", 1),
      opening_meter: whole("$ >= 0", 0),
    },
    unique: [["object_id"]],
    index: [["workcenter_id"]],
    checks: ["kind = 'mould' OR workcenter_id IS NOT NULL"],
    raw: [
      "CREATE UNIQUE INDEX $_mould_idx ON $ (workcenter_id) WHERE kind = 'mould' AND workcenter_id IS NOT NULL AND deleted_at IS NULL",
    ],
  },
  equipment_usage: {
    class: "ledger",
    columns: {
      equipment_id: ref("mfg_equipment"),
      operation_log_id: ref("mfg_operation_log"),
      run_min: { sql: "INTEGER NOT NULL DEFAULT 0", spec: { type: "integer" } },
      strokes: { sql: "INTEGER NOT NULL DEFAULT 0", spec: { type: "integer" } },
      reverses_id: optionalRef("mfg_equipment_usage"),
    },
    raw: [
      "CREATE UNIQUE INDEX $_reverses_idx ON $ (reverses_id) WHERE reverses_id IS NOT NULL",
    ],
    index: [["equipment_id", "created_at"], ["operation_log_id"]],
  },
  breakdown: {
    columns: {
      code: required,
      code_key: key("code"),
      equipment_id: ref("mfg_equipment"),
      reported_at: instant,
      description: required,
      reported_by: optionalRef("employee_staff"),
      fixed_at: optionalInstant,
      work_done: text,
      fixed_by: text,
    },
    search: ["code", "description", "work_done"],
    unique: [["code_key"]],
    index: [["equipment_id", "reported_at"], ["fixed_at"]],
    checks: [
      "fixed_at IS NULL OR (work_done <> '' AND fixed_at >= reported_at)",
    ],
  },
} satisfies Readonly<Record<string, SchemaTable>>;
const SCHEMA = defineSchema(ENGINE.prefix, TABLES);

/** The tables of the second step: the engine was published with the first. */
const LATER = defineSchema(ENGINE.prefix, {
  // A closing that a later day took back, with what the order cost then: its report stays.
  reopening: {
    class: "ledger",
    columns: {
      work_order_id: ref("mfg_work_order"),
      closed_at: instant,
      reopened_at: instant,
      cost_json: object,
    },
    index: [["work_order_id"]],
  },
});

/** What an entry of goods says was spoilt, where no operation could: its number and, if told, why. */
const scrap_qty = scaled("qty4");
const scrap_reason_id = optionalRef("mfg_reason");
const MFG_SCHEMA_V3_SQL = Object.entries({ scrap_qty, scrap_reason_id })
  .map(
    ([name, { sql }]) =>
      `ALTER TABLE ${ENGINE.prefix}posting ADD COLUMN ${name} ${sql.replaceAll("$", name)};`
  )
  .join("\n");
/** The posting as every step has left it. */
const POSTING = defineSchema(ENGINE.prefix, {
  posting: {
    ...TABLES.posting,
    columns: { ...TABLES.posting.columns, scrap_qty, scrap_reason_id },
  },
});

/** The declarations of the tables by their short name, for the store. */
const MFG_TABLE = { ...LATER.table, ...SCHEMA.table, ...POSTING.table };

/** A table of the engine by its name without the prefix. */
type MfgTableName = keyof typeof MFG_TABLE;

/** The words the search reads of every lot, kept as they are read. */
const LOT_SEARCH_SQL = `CREATE INDEX mfg_lot_search_idx ON stock_lot
  (product_id, ${wordsOf("lot_key")}) WHERE deleted_at IS NULL;`;
const MFG_SCHEMA_V1_SQL = `${SCHEMA.sql}
${LOT_SEARCH_SQL}`;
/** A schema opens with the settings table, which the first step has made. */
const MFG_SCHEMA_V2_SQL = LATER.sql.slice(
  defineSchema(ENGINE.prefix, {}).sql.length
);
const SETTING_TABLE = MFG_TABLE.setting;
/** The declarations of the tables, for the undo stack, the sample and the backup. */
const MFG_TABLES = Object.freeze([
  ...SCHEMA.tables.map((table) =>
    table.name === MFG_TABLE.posting.name ? MFG_TABLE.posting : table
  ),
  ...LATER.tables.filter(({ name }) => name !== SETTING_TABLE.name),
]);

export type { MfgTableName };
export {
  ENGINE,
  MFG_SCHEMA_V1_SQL,
  MFG_SCHEMA_V2_SQL,
  MFG_SCHEMA_V3_SQL,
  MFG_TABLE,
  MFG_TABLES,
  SETTING_TABLE,
};
