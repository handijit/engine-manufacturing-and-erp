import type { FieldRenderer } from "@handijitcom/app-kit/records";

import { CUSTOMERS, RecordBox, SUPPLIERS } from "./kit";
import type { Filters } from "./kit";

/** A firm's box that offers one side of the trade only, for a record's own form. */
const firmOf =
  (label: string, filters: Filters, isAddable = true): FieldRenderer =>
  ({ control, onChange, value }) => (
    <RecordBox
      control={control}
      label={label}
      channel="party.contact"
      filters={filters}
      isAddable={isAddable}
      value={(value ?? null) as string | null}
      onChange={onChange}
    />
  );

const customerOnly = { contact: firmOf("Müşteri", CUSTOMERS) } as const;
const supplierOnly = { contact: firmOf("Tedarikçi", SUPPLIERS) } as const;

export { customerOnly, firmOf, supplierOnly };
