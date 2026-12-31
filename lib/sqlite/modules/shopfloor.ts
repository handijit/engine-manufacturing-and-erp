import { sortKeyTr } from "@handijitcom/tr";
import {
  REASON,
  OPERATION_EVENTS,
} from "@handijitcom/engine-manufacturing-and-erp";
import {
  operation,
  operationTable,
  tableRecord,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { z } from "zod";

import { freeCode, IN, refuse } from "../kit";
import { whyIfTold } from "../order-form";
import type { OperationEvents } from "../production/events";
import { createScanReader, scanState } from "../production/scan";
import { MFG_TABLE } from "../schema";
import type { MfgWorld } from "../world";

/** `shopfloor`: what happens at the stations, by hand or by the workshop's cards, and why. */
const shopfloorModule = (
  world: MfgWorld,
  { events }: { readonly events: OperationEvents }
): OperationTable => {
  const { data, nextCode, operations, read, record, store } = world;
  const scan = createScanReader(world, { events });
  const reasons = store("reason");
  const service = tableRecord(data, {
    table: MFG_TABLE.reason,
    select: "t.kind, t.code, t.name, t.planned",
    booleans: ["planned"],
    sorts: { kind: "t.kind", code: "t.code_key", name: "t.name_sort" },
    filters: { kind: "t.kind" },
    name: "t.name_sort",
    keys: { code: "code_key" },
    write: ({ previous, value }) => ({
      kind: value("kind"),
      ...freeCode(
        reasons,
        textOf(value("code")).trim() || nextCode("reason", "N"),
        previous?.id
      ),
      name: value("name"),
      name_sort: sortKeyTr(value("name") as string),
      planned: value("planned") === true ? 1 : 0,
    }),
    canRemove: ({ id }) => {
      if (
        read.one(
          `SELECT 1 FROM mfg_operation_log WHERE reason_id = ?1
            UNION ALL SELECT 1 FROM mfg_posting WHERE scrap_reason_id = ?1 LIMIT 1`,
          id
        ) !== undefined
      )
        refuse(
          "WRONG_STATUS",
          "Bu neden üretim kaydında geçiyor, silinemez. Adını değiştirebilirsiniz."
        );
    },
  });
  return {
    ...record(REASON as never, service),
    ...operationTable(operations, "shopfloor", {
      "shopfloor.event": operation({
        input: z.object({
          operation: IN.id,
          event: z.enum(OPERATION_EVENTS as unknown as [string, ...string[]]),
          quantity: IN.quantity.nullable().default(null),
          reason: IN.id.nullable().default(null),
          justification: IN.note,
          employee: IN.id.nullable().default(null),
          at: z.iso.datetime().optional(),
        }),
        write: true,
        run: (input) => ({
          id: events.write({
            ...input,
            event: input.event as (typeof OPERATION_EVENTS)[number],
            source: "screen",
          }),
        }),
      }),
      /** What came out of an operation in one go: the sound, the spoilt and whether it is over. */
      "shopfloor.record": operation({
        input: z.object({
          operation: IN.id,
          good: IN.quantity.nullable().default(null),
          scrap: IN.quantity.nullable().default(null),
          reason: IN.id.nullable().default(null),
          justification: IN.note,
          employee: IN.id.nullable().default(null),
          isFinished: z.boolean().default(false),
        }),
        write: true,
        run: ({ good, isFinished, reason, scrap, ...common }) => {
          if (good === null && scrap === null)
            refuse("INVALID", "Sağlam ya da fire miktarını yazın.", {
              field: "good",
            });
          const write = (
            event: "finish" | "good" | "scrap",
            of: object = {}
          ): string =>
            events.write({ ...common, ...of, event, source: "screen" });
          return {
            ids: [
              ...(good === null ? [] : [write("good", { quantity: good })]),
              ...(scrap === null
                ? []
                : [write("scrap", { quantity: scrap, reason })]),
              ...(isFinished ? [write("finish")] : []),
            ],
          };
        },
      }),
      "shopfloor.event.reverse": operation({
        input: z.object({
          event: IN.id,
          reason: whyIfTold(),
        }),
        write: true,
        run: ({ event, reason }) => ({ id: events.reverse(event, reason) }),
      }),
      "shopfloor.scan": operation({
        input: z.object({
          code: z.string().min(1).max(200),
          state: scanState.default(scanState.parse({})),
        }),
        write: true,
        run: ({ code, state }) => scan(code, state),
      }),
    }),
  };
};

export { shopfloorModule };
