import { ACCESS_MODULE } from "@handijitcom/access/sqlite";
import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { ASSET_MODULE } from "@handijitcom/domain-asset/sqlite";
import { ATTACHMENT_MODULE } from "@handijitcom/domain-attachment/sqlite";
import { COMMERCIAL_DOCUMENT_MODULE } from "@handijitcom/domain-commercial-document/sqlite";
import { CUSTOM_FIELD_MODULE } from "@handijitcom/domain-custom-field/sqlite";
import { EMPLOYEE_MODULE } from "@handijitcom/domain-employee/sqlite";
import { MANUFACTURING_MODULE } from "@handijitcom/domain-manufacturing/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { PRODUCT_MODULE } from "@handijitcom/domain-product/sqlite";
import { REMINDER_MODULE } from "@handijitcom/domain-reminder/sqlite";
import { STOCK_MODULE } from "@handijitcom/domain-stock/sqlite";
import { TAX_MODULE } from "@handijitcom/domain-tax/sqlite";
import { PRINT_MODULE } from "@handijitcom/print/sqlite";
import { WORKFLOW_MODULE } from "@handijitcom/workflow/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import {
  ENGINE,
  MFG_SCHEMA_V1_SQL,
  MFG_SCHEMA_V2_SQL,
  MFG_SCHEMA_V3_SQL,
  MFG_TABLES,
} from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  ACCESS_MODULE,
  WORKFLOW_MODULE,
  PRINT_MODULE,
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
  TAX_MODULE,
  CUSTOM_FIELD_MODULE,
  ATTACHMENT_MODULE,
  REMINDER_MODULE,
  PRODUCT_MODULE,
  STOCK_MODULE,
  COMMERCIAL_DOCUMENT_MODULE,
  MANUFACTURING_MODULE,
  ASSET_MODULE,
  EMPLOYEE_MODULE,
];

/** The engine's own module. */
const MFG_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: MFG_TABLES,
  steps: [MFG_SCHEMA_V1_SQL, MFG_SCHEMA_V2_SQL, MFG_SCHEMA_V3_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const MFG_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  MFG_MODULE,
]);

export { MFG_MIGRATION_CHAIN, MFG_MODULE };
