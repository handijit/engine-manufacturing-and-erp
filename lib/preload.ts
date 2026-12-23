import { exposeProgramBridge } from "@handijitcom/app-kit/preload";

/**
 * The engine's main-side channel a page reaches. Its name is written here, so the program bundles
 * only app-kit's small preload (a test holds it equal to the shared entry's).
 */
const MFG_PRELOAD_CHANNELS = Object.freeze({
  invoke: Object.freeze({ "attachments:call": true } as const),
});

/** The preload of a program on the engine: `window.desktop` with the program's channels. */
const exposeMfgProgramBridge = (): void => {
  exposeProgramBridge(MFG_PRELOAD_CHANNELS);
};

export { exposeMfgProgramBridge, MFG_PRELOAD_CHANNELS };
