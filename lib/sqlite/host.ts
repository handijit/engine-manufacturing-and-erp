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
import { createCosting } from "./costing";
import { createGoods } from "./goods";
import { createLotRules } from "./lots";
import { bomModule } from "./modules/bom";
import { catalogModule } from "./modules/catalog";
import { coreModule } from "./modules/core";
import { costingModule } from "./modules/costing";
import { dashboardModule } from "./modules/dashboard";
import { ordersModule } from "./modules/orders";
import { outsourcingModule } from "./modules/outsourcing";
import { partyModule } from "./modules/party";
import { purchasingModule } from "./modules/purchasing";
import { sampleModule } from "./modules/sample";
import { shellModule } from "./modules/shell";
import { shopfloorModule } from "./modules/shopfloor";
import { staffModule } from "./modules/staff";
import { stockModule } from "./modules/stock";
import { traceModule } from "./modules/trace";
import { transferModule } from "./modules/transfer";
import { workordersModule } from "./modules/workorders";
import { createPackages } from "./packages";
import { createPapers } from "./papers";
import { installPlaces } from "./places";
import { createOrderCosts } from "./production/costs";
import { createOperationEvents } from "./production/events";
import { createOrderFlow } from "./production/flow";
import { createProduction } from "./production/orders";
import { ENGINE } from "./schema";
import { createTrace } from "./trace";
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
      const goods = createGoods(world);
      const lots = createLotRules(world);
      const costing = createCosting(world);
      const flow = createOrderFlow(world);
      const production = createProduction(world, { flow, goods });
      const orderCost = createOrderCosts(world, { costing, production });
      const events = createOperationEvents(world, { production });
      const papers = createPapers(world);
      const packages = createPackages(world);
      const trace = createTrace(world);
      const operations = {
        ...coreModule(world),
        ...partyModule(world),
        ...catalogModule(world),
        ...bomModule(world),
        ...stockModule(world, { goods, lots, papers }),
        ...ordersModule(world, { goods, lots, packages, papers, production }),
        ...purchasingModule(world, { goods, papers, production }),
        ...workordersModule(world, {
          costing,
          flow,
          goods,
          lots,
          orderCost,
          production,
        }),
        ...shopfloorModule(world, { events }),
        ...outsourcingModule(world, { events, production }),
        ...traceModule(world, { lots, packages, trace }),
        ...costingModule(world, { costing, orderCost, production }),
        ...staffModule(world),
        ...shellModule(world, {
          sources: world.registry.sources,
          hasRecords: () =>
            world.read.one("SELECT 1 FROM product_product LIMIT 1") !==
            undefined,
        }),
        ...dashboardModule(world),
        ...transferModule(world),
        ...sampleModule(world, sector.sample ?? NO_SAMPLE),
        ...sector.operations?.(world),
      };
      world.outputs.install();
      installPlaces(world);
      papers.installSeries();
      return operations;
    },
  });

export type { MfgDataHostOptions };
export { createMfgDataHost };
