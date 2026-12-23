import type { RecordDefinition } from "@handijitcom/engine-kit";

import {
  CONTACT,
  EMPLOYEE,
  PRODUCT,
  REASON,
  RECIPE,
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
  WORK_ORDER,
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
