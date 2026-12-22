import { DOC_TEMPLATE_MODULE } from "@handijitcom/doc-template/sqlite";
import { PARTY_MODULE } from "@handijitcom/domain-party/sqlite";
import { defineEngineModule } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  EngineModuleSpec,
} from "@handijitcom/engine-kit/sqlite";
import { REPORT_MODULE } from "@handijitcom/report/sqlite";

import { ENGINE, MFG_SCHEMA_V1_SQL, MFG_TABLES } from "./schema";

/** The packages' tables, in the engine document's order (section 3.3). */
const PACKAGE_MODULES: readonly EngineModuleSpec[] = [
  REPORT_MODULE,
  DOC_TEMPLATE_MODULE,
  PARTY_MODULE,
];

/** The engine's own module. */
const MFG_MODULE: EngineModule = defineEngineModule({
  name: ENGINE.name,
  layer: "engine",
  tables: MFG_TABLES,
  steps: [MFG_SCHEMA_V1_SQL],
});

/** The migration chain (engine document section 3.3): it only ever grows. */
const MFG_MIGRATION_CHAIN: readonly EngineModule[] = Object.freeze([
  ...PACKAGE_MODULES.map((module) => defineEngineModule(module)),
  MFG_MODULE,
]);

export { MFG_MIGRATION_CHAIN, MFG_MODULE };
