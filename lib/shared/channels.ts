import {
  ENGINE_KIT_INTERNAL_CHANNELS,
  ENGINE_KIT_OPERATIONS,
  engineChannels,
} from "@handijitcom/engine-kit";
import type { ChannelAccess } from "@handijitcom/engine-kit";

import { RECORDS, SERVICE_RECORDS } from "./records";

/** The outputs main asks the data process for, never a page. */
const MFG_OUTPUT_CHANNELS = Object.freeze([
  "outputs.render",
  "outputs.merge",
  "outputs.excel",
] as const);

/** The hand-written operations (engine document section 5.2), each with its access. */
const MFG_OPERATIONS: Readonly<Record<string, ChannelAccess>> = Object.freeze({
  "bom.bom.newRevision": "write",
  "bom.bom.activate": "write",
  "bom.explode": "read",
  "workorders.detail": "read",
  "workorders.availability": "read",
  "workorders.createMissing": "write",
  "workorders.release": "write",
  "workorders.withdraw": "write",
  "workorders.issue": "write",
  "workorders.issue.find": "read",
  "workorders.receiveOutput": "write",
  "workorders.posting.reverse": "write",
  "workorders.close": "write",
  "workorders.reopen": "write",
  "workorders.cancel": "write",
  "workorders.queue": "read",
  "workorders.queue.reorder": "write",
  "shopfloor.event": "write",
  "shopfloor.event.reverse": "write",
  "shopfloor.scan": "write",
  "costing.standard.recompute": "write",
  "costing.product": "read",
  "costing.workOrder": "read",
  "dashboard.report.list": "read",
  "dashboard.report.get": "read",
  "dashboard.report.page": "read",
});

/** The engine's channels: the records', the shared operations and its own. */
const MFG_CHANNELS = engineChannels({
  records: [...RECORDS, ...SERVICE_RECORDS],
  operations: { ...ENGINE_KIT_OPERATIONS, ...MFG_OPERATIONS },
  internal: [...ENGINE_KIT_INTERNAL_CHANNELS, ...MFG_OUTPUT_CHANNELS],
});

export { MFG_CHANNELS, MFG_OPERATIONS, MFG_OUTPUT_CHANNELS };
