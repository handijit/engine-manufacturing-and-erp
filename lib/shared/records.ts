import type { RecordDefinition } from "@handijitcom/engine-kit";

import {
  BREAKDOWN,
  CONTACT,
  CONTROL_PLAN,
  CORRECTIVE_ACTION,
  EQUIPMENT,
  INSPECTION,
  NONCONFORMITY,
  CUSTOMER_ORDER,
  EMPLOYEE,
  LOT,
  OUTSOURCE_JOB,
  PACKAGE,
  PAPER_SERIES,
  PRODUCT,
  PURCHASE_ORDER,
  REASON,
  RECALL,
  RECEIPT,
  SUPPLIER_RETURN_PAPER,
  RECIPE,
  SHIPMENT,
  WAREHOUSE,
  WORK_ORDER,
  WORKCENTER,
} from "./records/index";

/** The records engine-kit keeps itself (their tables come from the definition). */
const RECORDS: readonly RecordDefinition[] = Object.freeze([]);

/** The records a domain package or the engine's own service keeps (`serviceRecordOps`). */
const SERVICE_RECORDS = Object.freeze([
  CONTACT,
  PRODUCT,
  WORKCENTER,
  RECIPE,
  WAREHOUSE,
  REASON,
  EMPLOYEE,
  CUSTOMER_ORDER,
  WORK_ORDER,
  LOT,
  RECEIPT,
  SUPPLIER_RETURN_PAPER,
  SHIPMENT,
  PURCHASE_ORDER,
  PACKAGE,
  RECALL,
  OUTSOURCE_JOB,
  CONTROL_PLAN,
  INSPECTION,
  NONCONFORMITY,
  CORRECTIVE_ACTION,
  EQUIPMENT,
  BREAKDOWN,
  PAPER_SERIES,
]) as unknown as readonly RecordDefinition[];

/** Every record, in the order the export and the import list them. */
const ALL_RECORDS: readonly RecordDefinition[] = Object.freeze([
  ...RECORDS,
  ...SERVICE_RECORDS,
]);

/** Whether a record goes into the Excel export; one that declares no columns stays out. */
const isExported = (record: Pick<RecordDefinition, "export">): boolean =>
  typeof record.export === "object";

/** Whether a spreadsheet can bring the record in. */
const isImported = (record: Pick<RecordDefinition, "import">): boolean =>
  typeof record.import === "object";

export { ALL_RECORDS, isExported, isImported, RECORDS, SERVICE_RECORDS };
