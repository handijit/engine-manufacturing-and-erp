import { useEngine } from "@handijitcom/app-kit/program-react";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import {
  PatternState,
  Reference,
  TableCard,
  useNavigation,
  useOpen,
  WriteButton,
} from "@handijitcom/app-kit/react";
import type { RecordAction, RecordPage } from "@handijitcom/app-kit/react";
import {
  Button,
  DataTable,
  formatNumber,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { NONE } from "./kit";
import type { Filters } from "./kit";
import { RecordTable, useRows, useTabs } from "./list";
import type { ColumnSpec } from "./list";
import type { ListView, Route } from "./routes";

/** A table's column in one line. */
const col = <Line,>(
  key: string,
  label: string,
  render: (line: Line) => ReactNode,
  more: Partial<DataTableColumn<Line>> = {}
): DataTableColumn<Line> => ({ key, label, render, ...more });
const NUMERIC = { isNumeric: true } as const;
const MONEY = { isNumeric: true, isMoney: true } as const;
const FIXED = { isAlwaysVisible: true } as const;
/** The last column: what is done with one line. */
const actions = <Line,>(
  render: (line: Line) => ReactNode
): DataTableColumn<Line> => ({
  key: "actions",
  srLabel: "İşlem",
  align: "end",
  isPrintHidden: true,
  render: (line) => <span className="mfg-row__actions">{render(line)}</span>,
});

/** A write of a record's page. */
const act = (
  id: string,
  label: string,
  onSelect: () => void,
  more: { readonly isDanger?: boolean; readonly isWrite?: boolean } = {}
): RecordAction => ({ id, label, isWrite: true, onSelect, ...more });

type LineTableProps<Line extends object> = {
  readonly title: string;
  readonly rows: readonly Line[];
  readonly columns: readonly DataTableColumn<Line>[];
  readonly keyOf: (line: Line) => string;
  readonly empty: string;
  readonly onOpen?: ((line: Line) => void) | undefined;
};

/** Lines an operation answered, as the table of a list page. */
const LineTable = <Line extends object>({
  columns,
  empty,
  keyOf,
  onOpen,
  rows,
  title,
}: LineTableProps<Line>): ReactElement => (
  <DataTable<Line>
    label={title}
    rows={rows}
    getRowKey={keyOf}
    emptyMessage={empty}
    columns={[...columns]}
    {...(onOpen === undefined ? {} : { onRowActivate: onOpen })}
  />
);

/** The same table in a card of a record's page. */
const Lines = <Line extends object>({
  footer,
  toolbar,
  ...table
}: LineTableProps<Line> & {
  readonly toolbar?: ReactNode;
  readonly footer?: ReactNode;
}): ReactElement => (
  <TableCard
    title={table.title}
    {...(toolbar === undefined ? {} : { toolbar })}
    {...(footer === undefined ? {} : { footer })}
  >
    <LineTable<Line> {...table} />
  </TableCard>
);

/** The page of a record by its definition's id; a small list's records have none. */
const PAGE_OF: Readonly<Record<string, Route["view"]>> = {
  customer_order: "order",
  shipment: "shipment",
  contact: "contact",
  work_order: "work-order",
  outsource_job: "outsource",
  lot: "lot",
  receipt: "receipt",
  supplier_return: "supplier-return",
  package: "package",
  recall: "recall",
  inspection: "inspection",
  nonconformity: "nonconformity",
  corrective_action: "action",
  equipment: "equipment",
  purchase_order: "purchase-order",
  product: "product",
};

/** The way to the next rows of a card's table, with how many there are; nothing when all are there. */
const moreOf = ({
  more,
  rows,
  total,
}: ReturnType<typeof useRows>): ReactNode =>
  rows.length >= total ? undefined : (
    <>
      {`${formatNumber(total)} kayıttan ilk ${formatNumber(rows.length)} tanesi`}
      {more === undefined ? null : (
        <Button
          type="button"
          variant={UIVariant.GHOST}
          size={UISize.SMALL}
          onClick={more}
        >
          Daha fazla göster
        </Button>
      )}
    </>
  );

/** The records of another kind that belong to this one, each leading to its page. */
const Related = ({
  columns,
  empty,
  filters,
  record,
  title,
  toolbar,
}: {
  readonly record: string;
  readonly title: string;
  readonly filters: Filters;
  readonly columns: readonly ColumnSpec[];
  readonly empty: string;
  readonly toolbar?: ReactNode;
}): ReactElement => {
  const { recordOf } = useEngine();
  const open = useOpen<Route>();
  const { channel } = recordOf(record) as AnyRecordDefinition;
  const list = useRows(channel as string, { filters });
  const page = PAGE_OF[record];
  return (
    <TableCard
      title={title}
      {...(toolbar === undefined ? {} : { toolbar })}
      footer={moreOf(list)}
    >
      <PatternState
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
      >
        <RecordTable
          record={record}
          label={title}
          rows={list.rows}
          columns={columns}
          emptyMessage={empty}
          onOpen={
            page === undefined ? undefined : ({ id }) => open(page, id)?.()
          }
        />
      </PatternState>
    </TableCard>
  );
};

/** A name that leads to its record's page. */
const Link = ({
  id,
  text,
  view,
}: {
  readonly view: Route["view"];
  readonly id: unknown;
  readonly text: unknown;
}): ReactElement => {
  const open = useOpen<Route>();
  return (
    <Reference
      text={(text ?? NONE) as string}
      onOpen={open(view, (id ?? null) as string | null)}
    />
  );
};

/** The tabs of a menu item's page, the open one kept in its route. */
const useListTabs = <Id extends string>({
  items,
  tab,
  title,
  view,
}: {
  readonly view: ListView;
  readonly title: string;
  readonly tab: string | undefined;
  readonly items: Parameters<typeof useTabs<Id>>[0]["items"];
}): ReturnType<typeof useTabs<Id>> => {
  const navigation = useNavigation<Route>();
  return useTabs<Id>({
    title,
    testId: view,
    items,
    tab,
    onChange: (id) => navigation.replace({ view, tab: id }),
  });
};

/** The tab of a record's page: the one its route names first, then the one the user opens. */
const useTab = (
  tab: string | undefined
): Pick<ComponentProps<typeof RecordPage>, "activeTabId" | "onTabChange"> => {
  const [current, setCurrent] = useState(tab);
  return {
    ...(current === undefined ? {} : { activeTabId: current }),
    onTabChange: setCurrent,
  };
};

/** A small button of a row that does not open the row. */
const RowButton = ({
  children,
  onClick,
  ...button
}: Omit<ComponentProps<typeof WriteButton>, "onClick" | "size" | "type"> & {
  readonly onClick: () => void;
}): ReactElement => (
  <WriteButton
    type="button"
    size={UISize.SMALL}
    variant={UIVariant.GHOST}
    {...button}
    onClick={(event) => {
      event.stopPropagation();
      onClick();
    }}
  >
    {children}
  </WriteButton>
);

export {
  act,
  actions,
  col,
  FIXED,
  Lines,
  LineTable,
  Link,
  MONEY,
  moreOf,
  NUMERIC,
  Related,
  RowButton,
  useListTabs,
  useTab,
};
