import { attachmentOps } from "@handijitcom/domain-attachment";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import type { MfgWorld } from "../world";

/**
 * `attachments`: the records of the drawings and papers. Main keeps the files and asks for these
 * over a channel no page reaches (`ATTACHMENT_RECORDS_CHANNEL`).
 */
const attachmentsModule = ({
  data,
  program,
}: Pick<MfgWorld, "data" | "program">): OperationTable =>
  program.isModuleOn("attachments")
    ? (attachmentOps(createAttachmentStore(data)) as OperationTable)
    : {};

export { attachmentsModule };
