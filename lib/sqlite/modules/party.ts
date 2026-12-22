import {
  CONTACT,
  CONTACT_KINDS,
  labelOf,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";

import { refuse } from "../kit";
import { hit } from "../world";
import type { MfgWorld } from "../world";

/** The papers a firm may stand on: its name must stay readable there. */
const PAPERS = [
  {
    name: "sipariş ya da sevk",
    sql: `SELECT 1 FROM commercialdocument_document d JOIN party_account a ON a.id = d.account_id
      WHERE a.contact_id = ? AND d.deleted_at IS NULL`,
  },
  {
    name: "fason gönderimi",
    sql: `SELECT 1 FROM mfg_outsource o JOIN party_account a ON a.id = o.vendor_id
      WHERE a.contact_id = ? AND o.deleted_at IS NULL`,
  },
  {
    name: "uygunsuzluk",
    sql: `SELECT 1 FROM mfg_nonconformity n JOIN party_account a ON a.id = n.account_id
      WHERE a.contact_id = ? AND n.deleted_at IS NULL`,
  },
] as const;

/** `party`: customers, suppliers and subcontractors. */
const partyModule = ({
  contacts,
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
  return record(CONTACT as never, {
    ...contacts,
    remove: (row, previous) => {
      const used = PAPERS.find(
        ({ sql }) => read.one(`${sql} LIMIT 1`, row.id) !== undefined
      );
      if (used !== undefined)
        refuse(
          "WRONG_STATUS",
          `Bu firma silinemez: ${used.name} içinde geçiyor.`
        );
      contacts.remove(row, previous);
    },
  });
};

export { partyModule };
