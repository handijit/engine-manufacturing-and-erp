import { uniqueKey } from "@handijitcom/data";
import {
  firstRunOps,
  operation,
  operationTable,
  searchOps,
} from "@handijitcom/engine-kit/sqlite";
import type {
  OperationTable,
  SearchSource,
} from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { refuse } from "../kit";
import type { MfgWorld } from "../world";

/** What Ctrl+K finds; each module gives its own source. */
type ShellOptions = {
  readonly sources: readonly SearchSource[];
  /** Whether the file has a record of its own: a restored one never asks for the first start. */
  readonly hasRecords: () => boolean;
};
type Scanned = {
  readonly kind: "lot" | "package" | "product" | "work_order";
  readonly id: string;
  /** The control a lot waits for. */
  readonly inspection: string | null;
};

/** `shell`: the first start, the search in the top bar and where a code that was read leads. */
const shellModule = (
  { data, operations, product, read, settings }: MfgWorld,
  { hasRecords, sources }: ShellOptions
): OperationTable => ({
  ...firstRunOps(operations, { data, settings, hasRecords }),
  ...searchOps(operations, { sources }),
  ...operationTable(operations, "shell", {
    "shell.scan.route": operation({
      input: z.object({ code: z.string().trim().min(1).max(200) }),
      run: ({ code }): Scanned | null => {
        const found = read.all<Scanned>(
          `SELECT 'lot' AS kind, l.id, (SELECT i.id FROM mfg_inspection i WHERE i.lot_id = l.id
              AND i.result = 'pending' AND i.deleted_at IS NULL ORDER BY i.opened_at LIMIT 1) AS inspection
            FROM stock_lot l WHERE l.lot_key = ?1 AND l.deleted_at IS NULL
          UNION ALL SELECT 'package', id, NULL FROM mfg_package WHERE code_key = ?1 AND deleted_at IS NULL
          UNION ALL SELECT 'work_order', id, NULL FROM mfg_work_order WHERE code_key = ?1 AND deleted_at IS NULL
          LIMIT 2`,
          uniqueKey(code)
        );
        if (found.length > 1)
          refuse(
            "CONFLICT",
            `${code} birden çok kayıtta var. Listeden arayıp seçin.`
          );
        const [record] = found;
        if (record !== undefined) return record;
        const card = product.barcodes.lookup(code);
        return card.found
          ? { kind: "product", id: card.productId, inspection: null }
          : null;
      },
    }),
  }),
});

export type { ShellOptions };
export { shellModule };
