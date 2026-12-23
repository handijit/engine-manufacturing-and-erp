import {
  createOperationJobs,
  engineProgramOptions,
} from "@handijitcom/app-kit/program";
import type { ProgramOptions } from "@handijitcom/app-kit/program";
import type { MfgProgramDefinition } from "@handijitcom/engine-manufacturing-and-erp";
import {
  ATTACHMENTS_CHANNEL,
  MFG_CHANNELS,
  OUTPUT_NAMES,
} from "@handijitcom/engine-manufacturing-and-erp";

import { createMfgExtension } from "./extension";

type MfgProgramOptions = ReturnType<typeof engineProgramOptions> &
  Required<Pick<ProgramOptions, "extension" | "jobs" | "outputs">>;

/**
 * The engine's part of app-kit's `startProgram`: the page's channels, those the licence guard
 * refuses in read-only mode, the outputs' names, the files and what runs by itself every night.
 */
const mfgProgramOptions = (
  program: MfgProgramDefinition
): MfgProgramOptions => {
  const options = engineProgramOptions({
    channels: MFG_CHANNELS,
    modules: program.modules,
  });
  return {
    ...options,
    writeChannels: [...options.writeChannels, ATTACHMENTS_CHANNEL],
    extension: createMfgExtension(),
    outputs: () => ({ titleOf: (output: string) => OUTPUT_NAMES[output] }),
    jobs: (data) =>
      createOperationJobs(
        data,
        [
          {
            channel: "costing.standard.recompute",
            label: "Standart maliyetler",
            schedule: { kind: "daily", at: "03:00" },
            module: "costing",
          },
        ],
        program.modules
      ),
  };
};

export type { MfgProgramOptions };
export { mfgProgramOptions };
