import {
  CONTACT,
  CONTACT_KINDS,
  labelOf,
} from "@handijitcom/engine-manufacturing-and-erp";
import { operation, operationTable } from "@handijitcom/engine-kit/sqlite";
import type { Contact } from "@handijitcom/domain-party";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { IN, refuse } from "../kit";
import { hit } from "../world";
import type { MfgWorld } from "../world";

/** The papers a firm may stand on: its name must stay readable there. */
const PAPERS = [
  {
    name: "sipariş ya da sevk",
    sql: `SELECT 1 FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND d.deleted_at IS NULL`,
  },
  {
    name: "fason gönderimi",
    sql: `SELECT 1 FROM mfg_outsource o JOIN party_account a ON a.id = o.vendor_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND o.deleted_at IS NULL`,
  },
  {
    name: "uygunsuzluk",
    sql: `SELECT 1 FROM mfg_nonconformity n JOIN party_account a ON a.id = n.account_id
      WHERE a.contact_id = ? AND a.deleted_at IS NULL AND n.deleted_at IS NULL`,
  },
] as const;

/** Whether a kind of firm buys or sells. */
const sideOf = (kind: unknown): string | undefined =>
  CONTACT_KINDS.find(({ value }) => value === kind)?.side;

/** `party`: customers, suppliers and subcontractors. */
const partyModule = ({
  contacts,
  operations,
  party,
  read,
  record,
  registry,
}: MfgWorld): OperationTable => {
  registry.sources.push({
    module: "party",
    find: (search, limit) =>
      contacts
        .list({
          search,
          filters: {},
          sort: { field: "name", direction: "asc" },
          offset: 0,
          limit,
        })
        .rows.map(({ id, kind, name }) =>
          hit(
            "contact",
            id,
            name as string,
            labelOf(CONTACT_KINDS, kind as string)
          )
        ),
  });
  const checkUnused = (id: string): void => {
    const used = PAPERS.find(
      ({ sql }) => read.one(`${sql} LIMIT 1`, id) !== undefined
    );
    if (used !== undefined)
      refuse(
        "WRONG_STATUS",
        `Bu firma silinemez: ${used.name} içinde geçiyor.`
      );
  };
  return {
    ...record(CONTACT as never, {
      ...contacts,
      remove: (row, previous) => {
        checkUnused(row.id);
        contacts.remove(row, previous);
      },
      // A file taken back asks what "Sil" asks: a firm a paper names stays.
      undoInsert: (row, previous) => {
        checkUnused(row.id);
        contacts.undoInsert(row, previous);
      },
    }),
    ...operationTable(operations, "party", {
      // The same firm written twice becomes one: every paper of the one that goes names the other.
      "party.contact.merge": operation({
        input: z.object({ keep: IN.id, merge: IN.id }),
        write: true,
        run: ({ keep, merge }) => {
          const [stays, goes] = [keep, merge].map(
            (id) =>
              party.contacts.get(id as never) ??
              refuse("NOT_FOUND", "Firma bulunamadı; silinmiş olabilir.")
          ) as [Contact, Contact];
          if (keep === merge || sideOf(stays.kind) !== sideOf(goes.kind))
            refuse(
              "INVALID",
              keep === merge
                ? "Başka bir firma seçin."
                : "Müşteri ile tedarikçi birleştirilmez.",
              { field: "merge" }
            );
          party.contacts.merge({
            keepId: stays.id,
            mergeId: goes.id,
            mergeVersion: goes.version,
          });
          return contacts.get(keep);
        },
      }),
      // The last firm merged into this one, which can still come back.
      "party.contact.merged": operation({
        input: z.object({ contact: IN.id }),
        run: ({ contact }) => party.contacts.lastMerged(contact as never),
      }),
      "party.contact.unmerge": operation({
        input: z.object({ merge: IN.id }),
        write: true,
        run: ({ merge }) => {
          party.contacts.unmerge({ mergeId: merge as never });
          return contacts.get(merge);
        },
      }),
    }),
  };
};

export { partyModule };
