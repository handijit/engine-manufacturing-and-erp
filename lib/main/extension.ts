import type { ProgramOptions } from "@handijitcom/app-kit/program";
import { createAttachmentExtension } from "@handijitcom/domain-attachment/electron";
import { ATTACHMENTS_CHANNEL } from "@handijitcom/engine-manufacturing-and-erp";
import { app, nativeImage, shell } from "electron";

/** The engine's own channel in main: the drawings of products and the papers of machines. */
const createMfgExtension = (): NonNullable<ProgramOptions["extension"]> => {
  const attachments = createAttachmentExtension({
    channel: ATTACHMENTS_CHANNEL,
    electron: { app, nativeImage, shell },
  });
  return {
    contract: attachments.contract,
    handlers: (context) => attachments.handlers(context) as never,
    atQuit: attachments.atQuit,
  };
};

export { createMfgExtension };
