import {
  ATTACHMENTS_CHANNEL,
  defineMfgProgram,
  OUTPUT_NAMES,
  MFG_CHANNELS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { mfgProgramOptions } from "@handijitcom/engine-manufacturing-and-erp/main";
import { exposeMfgProgramBridge } from "@handijitcom/engine-manufacturing-and-erp/preload";
import { contextBridge } from "electron";
import { expect, it } from "vitest";

const program = defineMfgProgram({
  id: "deneme",
  name: "Deneme",
  glyph: "program-frame",
});

it("gives startProgram the page's channels, the guarded writes and the outputs' names", () => {
  const options = mfgProgramOptions(program);
  expect(options.channels).toEqual(MFG_CHANNELS.all);
  expect(options.writeChannels).toEqual(
    expect.arrayContaining([...MFG_CHANNELS.writes])
  );
  const { titleOf } = options.outputs(undefined as never);
  for (const [output, name] of Object.entries(OUTPUT_NAMES))
    expect(titleOf?.(output)).toBe(name);
  expect(titleOf?.("unknown")).toBeUndefined();
  expect(options.writeChannels).toContain(ATTACHMENTS_CHANNEL);
  const channels = Object.keys(options.extension.contract.invoke);
  expect(channels).toEqual([ATTACHMENTS_CHANNEL]);
  // Every channel of the contract is answered.
  const handlers = options.extension.handlers({
    data: { request: () => Promise.reject(new Error("the data is not open")) },
    folders: { attachments: "none" },
    guard: { check: () => null },
  } as never);
  expect(Object.keys(handlers)).toEqual(channels);
});

it("works the standard costs out again every night, where the program has costs", () => {
  const jobsOf = (of: typeof program): readonly string[] =>
    mfgProgramOptions(of)
      .jobs({ request: () => Promise.resolve() } as never)
      .map(({ id }) => id);
  expect(jobsOf(program)).toEqual(["costing.standard.recompute"]);
  expect(jobsOf({ ...program, modules: ["core"] })).toEqual([]);
});

it("exposes one bridge, window.desktop", () => {
  exposeMfgProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
