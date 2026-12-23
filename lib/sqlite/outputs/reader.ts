import {
  EXPIRY_KIND_OPTIONS,
  labelOf,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { RecordServiceRow } from "@handijitcom/engine-kit";

import { refuse } from "../kit";
import type { MfgWorld } from "../world";

/** How a paper reads its record: as the lists and the pages of the program show it. */
type PaperReader = {
  /** A record of the engine, by its definition's id. */
  readonly need: (record: string, id: string) => RecordServiceRow;
  /** What a reading channel of the engine answers. */
  readonly ask: <T>(channel: string, input: object) => T;
  /** What the day a lot carries is called: the product's own word for it. */
  readonly expiryName: (lot: RecordServiceRow) => string;
};

const createPaperReader = ({
  ops,
  read,
  registry,
}: Pick<MfgWorld, "ops" | "read" | "registry">): PaperReader => ({
  need: (record, id) =>
    registry.services.get(record)?.get(id) ??
    refuse("NOT_FOUND", "Kayıt bulunamadı."),
  ask: <T>(channel: string, input: object) =>
    (ops[channel]?.(input) as { readonly value: T }).value,
  expiryName: (lot) =>
    lot["expires_on"] === null
      ? "Tüketim tarihi"
      : labelOf(
          EXPIRY_KIND_OPTIONS,
          (
            read.one<{ kind: string }>(
              "SELECT expiry_kind AS kind FROM product_product WHERE id = ?",
              lot["product"] as string
            ) as { kind: string }
          ).kind
        ),
});

export type { PaperReader };
export { createPaperReader };
