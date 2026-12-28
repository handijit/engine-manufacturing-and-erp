import { useEngine } from "@handijitcom/app-kit/program-react";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import {
  PatternState,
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
import type { DataTableColumn, DataTableDrafts } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";

import type { Filters } from "./kit";
import { Link, PAGE_OF } from "./links";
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
/** Numbers worked out, or read here and written elsewhere. */
const NUMERIC = { isNumeric: true, readOnly: "computed" } as const;
const MONEY = { isNumeric: true, isMoney: true, readOnly: "computed" } as const;
/** The numbers of what happened: a log is never rewritten, it is taken back. */
const LOGGED = { isNumeric: true, readOnly: "log" } as const;
/** The numbers of goods that moved: their paper is final. */
const MOVED = { isNumeric: true, readOnly: "final" } as const;
/** A column whose field always stands open in its row. */
const openField = <Line,>(): Partial<DataTableColumn<Line>> => ({
  isNumeric: true,
  isAlwaysVisible: true,
  edit: { draw: ({ render, row }) => render(row) },
});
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
  onSelect: () => void | Promise<void>,
  more: { readonly isDanger?: boolean; readonly isWrite?: boolean } = {}
): RecordAction => ({ id, label, isWrite: true, onSelect, ...more });

type LineTableProps<Line extends object> = {
  readonly title: string;
  readonly rows: readonly Line[];
  readonly columns: readonly DataTableColumn<Line>[];
  readonly keyOf: (line: Line) => string;
  readonly empty: string;
  readonly onOpen?: ((line: Line) => void | Promise<void>) | undefined;
  /** The new lines typed in the table itself. */
  readonly draftRows?: DataTableDrafts<Line>;
};

/** Lines an operation answered, as the table of a list page. */
const LineTable = <Line extends object>({
  columns,
  draftRows,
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
    {...(draftRows === undefined ? {} : { draftRows })}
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
          onChanged={list.reload}
          onOpen={
            page === undefined ? undefined : ({ id }) => open(page, id)?.()
          }
        />
      </PatternState>
    </TableCard>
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

/** The tab of a record's page: its route names it, so that Back and Yenile find it again. */
const useTab = (
  tab: string | undefined,
  /** What the tab on view still keeps; it answers whether the tab may change. */
  keep: () => Promise<boolean> = () => Promise.resolve(true)
): Pick<ComponentProps<typeof RecordPage>, "activeTabId" | "onTabChange"> => {
  const navigation = useNavigation<Route>();
  return {
    ...(tab === undefined ? {} : { activeTabId: tab }),
    onTabChange: (next) => {
      void keep().then((isKept) => {
        if (isKept)
          navigation.replace({ ...navigation.route, tab: next } as Route);
      });
    },
  };
};

/** A small button of a row that does not open the row. */
const RowButton = ({
  children,
  onClick,
  ...button
}: Omit<ComponentProps<typeof WriteButton>, "onClick" | "size" | "type"> & {
  readonly onClick: () => void | Promise<void>;
}): ReactElement => (
  <WriteButton
    type="button"
    size={UISize.SMALL}
    variant={UIVariant.GHOST}
    {...button}
    onClick={(event) => {
      event.stopPropagation();
      return onClick();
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
  LOGGED,
  MONEY,
  moreOf,
  MOVED,
  NUMERIC,
  openField,
  Related,
  RowButton,
  useListTabs,
  useTab,
};
