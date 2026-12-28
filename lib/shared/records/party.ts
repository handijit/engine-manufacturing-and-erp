import { contactFields, contactFilters } from "@handijitcom/domain-party";
import { defineRecord } from "@handijitcom/engine-kit";
import type { FieldMap } from "@handijitcom/engine-kit";

/**
 * What a firm is to the workshop, with what `domain-party` keeps of it: its side and the role
 * that tells a subcontractor from a supplier.
 */
const CONTACT_KINDS = Object.freeze([
  { value: "customer", label: "Müşteri", side: "customer" },
  { value: "supplier", label: "Tedarikçi", side: "supplier" },
  {
    value: "subcontractor",
    label: "Fason firması",
    side: "supplier",
    role: "subcontractor",
  },
] as const);

type ContactKindId = (typeof CONTACT_KINDS)[number]["value"];

/** What the accounts would show: this program keeps none (engine document, Kapsam). */
const ACCOUNT_FIELDS = ["balance", "overdue", "preferred_channel", "source"];

const fields: FieldMap = {
  ...Object.fromEntries(
    Object.entries(
      contactFields({ kinds: CONTACT_KINDS, opening: "none" })
    ).filter(([name]) => !ACCOUNT_FIELDS.includes(name))
  ),
  last_work: { kind: "text", label: "Son sipariş", readOnly: true },
  last_on: { kind: "date", label: "Son sipariş günü", readOnly: true },
  open_orders: { kind: "integer", label: "Açık sipariş", readOnly: true },
  notes: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
};

/** Firma (`party.contact`): a customer, a supplier or a subcontractor, by its own id. */
const CONTACT = defineRecord({
  id: "contact",
  module: "party",
  class: "main",
  channel: "party.contact",
  terms: { one: "contact", many: "contact.plural" },
  fields,
  title: "name",
  list: {
    columns: [
      { field: "name" },
      { field: "last_work", sortable: false },
      { field: "open_orders", sortable: false },
      { field: "last_on", sortable: false },
      { field: "phone", sortable: false },
      { field: "kind", sortable: false },
    ],
    defaultSort: { field: "name", direction: "asc" },
    filters: contactFilters(["kind"]),
  },
  import: { duplicates: ["phone", "tax_number"] },
  export: {
    columns: [
      "name",
      "kind",
      "tax_number",
      "tax_office",
      "phone",
      "open_orders",
      "last_on",
    ],
  },
});

export type { ContactKindId };
export { CONTACT, CONTACT_KINDS };
