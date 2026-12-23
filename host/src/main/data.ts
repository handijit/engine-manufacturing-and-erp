// The host's data process (Electron's utility process).
import { serveDataProcess } from "@handijitcom/data/electron";
import {
  createMfgDataHost,
  WORKSHOP_SAMPLE,
} from "@handijitcom/engine-manufacturing-and-erp/sqlite";

import { PROGRAM } from "../../program";

declare const __DOCUMENT_CSS__: string;

serveDataProcess(
  process.parentPort,
  createMfgDataHost({
    program: PROGRAM,
    stylesheet: __DOCUMENT_CSS__,
    sector: { sample: WORKSHOP_SAMPLE },
  })
);
