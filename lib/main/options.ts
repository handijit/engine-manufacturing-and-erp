import { engineProgramOptions } from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { MfgProgramDefinition } from "@handijitcom/engine-manufacturing-and-erp";
import {
  OUTPUT_NAMES,
  MFG_CHANNELS,
} from "@handijitcom/engine-manufacturing-and-erp";

type MfgProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, and the outputs' names.
 */
const mfgProgramOptions = (
  program: MfgProgramDefinition
): MfgProgramOptions => ({
  ...engineProgramOptions({
    channels: MFG_CHANNELS,
    modules: program.modules,
  }),
  outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
});

export type { MfgProgramOptions };
export { mfgProgramOptions };
