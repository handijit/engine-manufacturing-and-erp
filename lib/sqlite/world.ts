import type { DataContext } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import type { PartyStore } from "@handijitcom/domain-party/sqlite";
import type { MfgProgramDefinition } from "@handijitcom/engine-manufacturing-and-erp";
import { SETTING_DEFAULTS } from "@handijitcom/engine-manufacturing-and-erp";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationWorld,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { createParty } from "./party";
import { SETTING_TABLE } from "./schema";

/** What a world is made with. */
type WorldOptions = {
  readonly program: MfgProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** One open file's services (`createWorld`). */
type MfgWorld = EngineWorld & {
  readonly program: MfgProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  /** The cards, their accounts and the ledger. */
  readonly party: PartyStore;
};

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings and the outputs. A module adds the domain services it owns.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): MfgWorld => {
  const { context, undo } = engine;
  const { data, transaction } = context;
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  return {
    ...engine,
    program,
    data,
    operations,
    clock: createCompanyClock(data),
    settings: createSettingStore(data, {
      table: SETTING_TABLE,
      defaults: SETTING_DEFAULTS,
    }),
    outputs: createOutputs({
      data,
      store: createDocTemplateStore(data),
      company: () => companyLetterhead(data),
      stylesheet,
    }),
    party: createParty(data, context.events),
  };
};

export type { MfgWorld, WorldOptions };
export { createWorld };
