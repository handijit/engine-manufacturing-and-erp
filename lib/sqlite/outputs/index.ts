import type { Packages } from "../packages";
import type { MfgWorld } from "../world";
import { registerGoodsPapers } from "./goods";
import { registerProductionPapers } from "./production";
import { registerQualityPapers } from "./quality";
import { createPaperReader } from "./reader";

/** The engine's printed papers (engine document section 6.3). */
const registerOutputs = (
  world: MfgWorld,
  parts: { readonly packages: Packages }
): void => {
  const reader = createPaperReader(world);
  registerProductionPapers(world, reader);
  registerGoodsPapers(world, reader, parts);
  registerQualityPapers(world, reader);
};

export { registerOutputs };
