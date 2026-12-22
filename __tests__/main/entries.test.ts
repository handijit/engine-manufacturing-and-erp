import {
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
});

it("exposes one bridge, window.desktop", () => {
  exposeMfgProgramBridge();
  expect(contextBridge.exposeInMainWorld).toHaveBeenCalledWith(
    "desktop",
    expect.anything()
  );
});
