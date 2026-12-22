import { STAFF_FIELDS } from "@handijitcom/domain-employee";
import { defineRecord } from "@handijitcom/engine-kit";

/** Çalışan (`staff.employee`): who does the work; the code is on the card that is read. */
const EMPLOYEE = defineRecord({
  id: "employee",
  module: "staff",
  class: "main",
  channel: "staff.employee",
  terms: { one: "employee", many: "employee.plural" },
  fields: {
    name: STAFF_FIELDS.name,
    code: {
      kind: "code",
      label: "Personel kodu",
      search: true,
      help: "Personel kartında okutulur. Boş bırakılırsa program verir.",
    },
    title: STAFF_FIELDS.title,
    phone: STAFF_FIELDS.phone,
    active: STAFF_FIELDS.active,
  },
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "code", sortable: false },
      { field: "title", sortable: false },
      { field: "active", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: [
      { id: "active", label: "Çalışıyor", field: "active", kind: "boolean" },
    ],
  },
  import: {
    headers: { name: ["Ad", "Personel", "Çalışan"], code: ["Sicil no", "Kod"] },
  },
  export: { columns: ["code", "name", "title", "phone", "active"] },
});

export { EMPLOYEE };
