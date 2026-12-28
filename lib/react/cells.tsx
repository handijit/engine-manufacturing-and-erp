import {
  sayError,
  useProgramRecordCells,
} from "@handijitcom/app-kit/program-react";
import { RecordLink } from "@handijitcom/ui";
import type {
  DataTableCellEdit,
  DataTableColumn,
  DataTableReadOnlyReason,
} from "@handijitcom/ui";
import { dateCell, textCell } from "@handijitcom/ui/table-cells";

import { useDiscountCell } from "./discount";
import { useDefinition, useWrite } from "./kit";
import type { Row } from "./kit";
import { Link, PAGE_OF } from "./links";

type Column = DataTableColumn<Row>;

/** The records written by their own steps: no form of theirs changes a value. */
const BY_STEPS: Readonly<Record<string, DataTableReadOnlyReason>> = {
  shipment: "final",
  receipt: "final",
  supplier_return: "final",
  outsource_job: "final",
  lot: "computed",
  recall: "page",
  inspection: "page",
};

const isDraft = ({ status }: Row): boolean => status === "draft";
const isOpen = ({ status }: Row): boolean => status === "open";
/** The rows, or a row's one value, the engine still changes; the others are read. */
const CHANGES: Readonly<Record<string, (row: Row, key: string) => boolean>> = {
  customer_order: isDraft,
  purchase_order: isDraft,
  work_order: (row, key) =>
    isDraft(row) ||
    (!["closed", "cancelled"].includes(row["status"] as string) &&
      !["planned_qty", "product"].includes(key)),
  nonconformity: isOpen,
  corrective_action: isOpen,
  package: isOpen,
};

/** Edited only in the rows `canEdit` answers for; in the others the cell is read. */
const editIn = <Each,>(
  { draw }: DataTableCellEdit<Each>,
  canEdit: (row: Each) => boolean
): DataTableCellEdit<Each> => ({
  draw: (slot) => (canEdit(slot.row) ? draw(slot) : slot.render(slot.row)),
});

/** A value an approved record keeps open through an operation of its own. */
type Step = {
  readonly key: string;
  readonly channel: string;
  readonly done: string;
  readonly canEdit: (row: Row) => boolean;
  readonly input: (id: string, value: unknown) => object;
  readonly kind: "date" | "text";
};
const isLiveOrder = ({ status }: Row): boolean =>
  !["draft", "cancelled", "closed", "shipped", "received"].includes(
    status as string
  );
const dueOn = (channel: string, done: string): Step => ({
  key: "due_on",
  kind: "date",
  channel,
  done,
  canEdit: isLiveOrder,
  input: (order, value) => ({ order, dueOn: value }),
});
const dispatchNo = (channel: string, id: string): Step => ({
  key: "dispatch_no",
  kind: "text",
  channel,
  done: "İrsaliye no kaydedildi.",
  canEdit: ({ status }) => status !== "cancelled",
  input: (of, value) => ({ [id]: of, dispatchNo: value }),
});
const STEPS: Readonly<Record<string, Step>> = {
  customer_order: dueOn("orders.order.setDueDate", "Termin değişti."),
  purchase_order: dueOn(
    "purchasing.order.setDueDate",
    "Beklenen tarih değişti."
  ),
  shipment: dispatchNo("orders.shipment.setDispatchNo", "shipment"),
  supplier_return: dispatchNo("stock.return.setDispatchNo", "id"),
  outsource_job: dispatchNo("outsourcing.setDispatchNo", "job"),
};

/** The orders whose whole takes a discount, by the operations that write it. */
const DISCOUNTED: Readonly<Record<string, string>> = {
  customer_order: "orders.order",
  purchase_order: "purchasing.order",
};

/**
 * A record's columns as its lists have them: a value typed by hand is edited in its cell as the
 * record's form writes it, a record it names is a link to its page, and what is worked out, final
 * or changed on the record's page says so. The `first` column opens the row's own record, also where
 * it names another one: pressing how a row begins is opening that row. A column that gives its own
 * `edit` or `readOnly` keeps it.
 */
const useCells = (
  record: string,
  {
    first,
    onChanged,
    onOpen,
  }: {
    readonly first?: string | undefined;
    readonly onChanged: () => void;
    readonly onOpen?: ((row: Row) => void | Promise<void>) | undefined;
  }
): ((column: Column) => Column) => {
  const { fields, title } = useDefinition(record);
  const cells = useProgramRecordCells<Row>(record, { onChanged });
  const write = useWrite();
  const canChange = CHANGES[record] ?? (() => true);
  const steps = STEPS[record];
  const discounted = DISCOUNTED[record];
  const discount = useDiscountCell(discounted ?? "", onChanged);

  const stepOf = ({ canEdit, channel, done, input, key, kind }: Step) => {
    const onSave = async (row: Row, value: unknown): Promise<string | null> => {
      try {
        await write(channel, input(row.id, value), {
          done,
          onUndone: onChanged,
        });
        onChanged();
        return null;
      } catch (error) {
        return sayError(error);
      }
    };
    return kind === "date"
      ? dateCell<Row>({
          canEdit,
          value: (row) => row[key] as string | null,
          onSave: (row, value) =>
            value === null ? "Tarihi yazın." : onSave(row, value),
        })
      : textCell<Row>({
          canEdit,
          maxLength: 40,
          value: (row) => (row[key] ?? "") as string,
          onSave,
        });
  };
  /** What a column of the record's own field takes. */
  const fieldCell = (key: string): Pick<Column, "edit" | "readOnly"> => {
    if (key === "discount" && discounted !== undefined)
      return { edit: discount };
    const cell = cells(key);
    const own =
      cell.edit === undefined || BY_STEPS[record] !== undefined
        ? null
        : editIn(cell.edit, (row) => canChange(row, key));
    const step = steps?.key === key ? { ...steps, edit: stepOf(steps) } : null;
    if (step !== null)
      return {
        edit: {
          draw: (slot) =>
            own === null || step.canEdit(slot.row)
              ? step.edit.draw(slot)
              : own.draw(slot),
        },
      };
    return own === null
      ? {
          readOnly:
            fields[key]?.readOnly === true
              ? "computed"
              : (BY_STEPS[record] ?? cell.readOnly ?? "computed"),
        }
      : { edit: own };
  };

  return (column) => {
    const { edit, key, readOnly, render, srLabel } = column;
    if (edit !== undefined || readOnly !== undefined || srLabel !== undefined)
      return column;
    const own: Column = {
      ...column,
      readOnly: "page",
      ...(onOpen === undefined
        ? {}
        : {
            render: (row, index) => (
              <RecordLink
                onOpen={() => {
                  // eslint-disable-next-line handijit/no-dropped-press -- a link to the record's page: pressed again it opens the same page
                  void onOpen(row);
                }}
              >
                {render?.(row, index)}
              </RecordLink>
            ),
          }),
    };
    if (key === title) return own;
    // "Müşteri adı" stands for the customer: a link to its page, or the choice itself.
    const base = /^(\w+?)_(?:name|number|no|code)$/u.exec(key)?.[1] ?? key;
    const field = fields[base];
    if (field?.kind === "ref") {
      const page = PAGE_OF[field.record];
      if (page !== undefined && key === first && onOpen !== undefined)
        return own;
      if (page !== undefined)
        return {
          ...column,
          readOnly: "page",
          render: (row, index) =>
            typeof row[base] === "string" ? (
              <Link view={page} id={row[base]} text={row[key]} />
            ) : (
              render?.(row, index)
            ),
        };
      return { ...column, ...fieldCell(base) };
    }
    return fields[key] === undefined
      ? { ...column, readOnly: "computed" }
      : { ...column, ...fieldCell(key) };
  };
};

export { editIn, useCells };
