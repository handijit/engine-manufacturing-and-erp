import { EMPLOYEE } from "@handijitcom/engine-manufacturing-and-erp";
import type { Staff } from "@handijitcom/domain-employee";
import { staffRecord } from "@handijitcom/domain-employee/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { textOf } from "@handijitcom/engine-kit/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";

import { refuse } from "../kit";
import type { MfgWorld } from "../world";

/** Where a person's name must stay readable: they leave, they are not removed. */
const MENTIONS = [
  "SELECT 1 FROM mfg_operation_log WHERE employee_id = ?",
  "SELECT 1 FROM mfg_inspection WHERE inspector_id = ? AND deleted_at IS NULL",
  "SELECT 1 FROM mfg_corrective_action WHERE owner_id = ? AND deleted_at IS NULL",
  "SELECT 1 FROM mfg_breakdown WHERE reported_by = ? AND deleted_at IS NULL",
];

/** `staff`: who works in the workshop, each with the code on their card. */
const staffModule = ({
  data,
  employee,
  nextCode,
  party,
  read,
  record,
}: MfgWorld): OperationTable => {
  const service = staffRecord(data, employee, {
    contacts: party.contacts,
    extra: {
      read: ({ code }) => ({ code }),
      save: (id, { values }) => {
        const card = employee.staff.get(id) as Staff;
        const said = textOf(values.code).trim();
        // The card is read by its code: it never goes without one.
        const code =
          said !== "" ? said : (card.code ?? nextCode("staff", "PER"));
        if (code !== card.code)
          employee.staff.save({ id, version: card.version, code });
      },
    },
  }) as unknown as RecordService;
  return record(EMPLOYEE as never, {
    ...service,
    remove: (item, previous) => {
      if (
        MENTIONS.some(
          (sql) => read.one(`${sql} LIMIT 1`, item.id) !== undefined
        )
      )
        refuse(
          "WRONG_STATUS",
          "Üretim kaydında adı geçen çalışan silinmez; Çalışıyor işaretini kaldırın."
        );
      service.remove(item, previous);
    },
  });
};

export { staffModule };
