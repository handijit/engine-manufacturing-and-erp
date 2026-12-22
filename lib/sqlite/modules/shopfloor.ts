import { REASON } from "@handijitcom/engine-manufacturing-and-erp";
import { tableRecord, textOf } from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { freeCode, refuse } from "../kit";
import { MFG_TABLE } from "../schema";
import type { MfgWorld } from "../world";

/** `shopfloor`: why a machine stood still or a piece was scrapped. */
const shopfloorModule = ({
  data,
  nextCode,
  read,
  record,
  store,
}: MfgWorld): OperationTable => {
  const reasons = store("reason");
  return record(
    REASON as never,
    tableRecord(data, {
      table: MFG_TABLE.reason,
      select: "t.kind, t.code, t.name, t.planned",
      booleans: ["planned"],
      sorts: { kind: "t.kind", code: "t.code_key", name: "t.name" },
      filters: { kind: "t.kind" },
      name: "t.name",
      keys: { code: "code_key" },
      write: ({ previous, value }) => ({
        kind: value("kind"),
        ...freeCode(
          reasons,
          textOf(value("code")).trim() || nextCode("reason", "N"),
          previous?.id
        ),
        name: value("name"),
        planned: value("planned") === true ? 1 : 0,
      }),
      canRemove: ({ id }) => {
        if (
          read.one(
            "SELECT 1 FROM mfg_operation_log WHERE reason_id = ? LIMIT 1",
            id
          ) !== undefined
        )
          refuse(
            "WRONG_STATUS",
            "Bu neden üretim kaydında geçiyor, silinemez. Adını değiştirebilirsiniz."
          );
      },
    })
  );
};

export { shopfloorModule };
