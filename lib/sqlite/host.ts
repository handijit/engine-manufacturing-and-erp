import type { DataHost } from "@handijitcom/data/node";
import type { MfgProgramDefinition } from "@handijitcom/engine-manufacturing-and-erp";
import { RECORDS } from "@handijitcom/engine-manufacturing-and-erp";
import { createEngineDataHost } from "@handijitcom/engine-kit/sqlite";
import type {
  EngineModule,
  OperationTable,
  SampleScript,
} from "@handijitcom/engine-kit/sqlite";

import { MFG_MIGRATION_CHAIN } from "./chain";
import { coreModule } from "./modules/core";
import { dashboardModule } from "./modules/dashboard";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { transferModule } from "./modules/transfer";
import { ENGINE } from "./schema";
import { createWorld } from "./world";
import type { MfgWorld } from "./world";
import { createWriteLock, ROW_LOCKS } from "./write-lock";
import type { RowLocks } from "./write-lock";

type MfgDataHostOptions = {
  readonly program: MfgProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()` of `@handijitcom/print/node`). */
  readonly stylesheet: string;
  /** The sector's data part: its `paket_` tables, its operations and its sample. */
  readonly sector?: {
    readonly modules?: readonly EngineModule[];
    readonly operations?: (world: MfgWorld) => OperationTable;
    readonly sample?: SampleScript;
    /** The rows of its own tables that may not change any more. */
    readonly locks?: RowLocks;
  };
  /** The clock in milliseconds; default `Date.now()`. */
  readonly now?: () => number;
};

const NO_SAMPLE: SampleScript = () => undefined;

/** The data process's host of a program on the engine, over `data.sqlite`. */
const createMfgDataHost = ({
  program,
  stylesheet,
  sector = {},
  now,
}: MfgDataHostOptions): DataHost =>
  createEngineDataHost({
    engine: ENGINE,
    databaseFile: "data.sqlite",
    modules: MFG_MIGRATION_CHAIN,
    records: RECORDS,
    isModuleOn: program.isModuleOn,
    text: program.text,
    beforeWrite: () => createWriteLock({ ...ROW_LOCKS, ...sector.locks }),
    ...(now === undefined ? {} : { now }),
    ...(sector.modules === undefined
      ? {}
      : { sector: { modules: sector.modules } }),
    operations: (engine) => {
      const world = createWorld(engine, { program, stylesheet });
      const operations = {
        ...coreModule(world),
        ...shellModule(world, { sources: [], hasRecords: () => false }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      return operations;
    },
  });

export type { MfgDataHostOptions };
export { createMfgDataHost };
