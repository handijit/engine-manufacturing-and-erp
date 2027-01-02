import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { RecordFilters, recordTerms } from "@handijitcom/app-kit/records";
import type {
  AnyRecordDefinition,
  FilterValues,
} from "@handijitcom/app-kit/records";
import {
  ListPage,
  useNavigation,
  useTabState,
  WriteFormDialog,
} from "@handijitcom/app-kit/react";
import {
  AppliedFilters,
  Button,
  DataTable,
  formatDate,
  formatNumber,
  TableCheckbox,
  Text,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useEffect, useState } from "react";

import {
  Badges,
  statusOf,
  textOfField,
  useDefinition,
  without as leaveOut,
} from "./kit";
import type { Filters, Page, Row, Status } from "./kit";
import { useCells } from "./cells";
import { useRefOptions } from "./form";
import type { Route } from "./routes";

type FieldDef = AnyRecordDefinition["fields"][string];
type Column = DataTableColumn<Row>;
/** A column by its field's name, drawn from the definition; or one of the page's own. */
type ColumnSpec = string | Column;

/** What a tab's own list takes of the page it stands on: the title, the tabs and the ⋯ menu. */
type Frame = Pick<
  ComponentProps<typeof ListPage>,
  "title" | "tabs" | "moreActions" | "testId"
>;

/** The states that are told beside a record's own. */
const FLAGS: Readonly<Record<string, Status>> = {
  is_short: { label: "Eksik malzeme", tone: "warning" },
  is_critical: { label: "Kritik", tone: "danger" },
  is_expired: { label: "Tarihi geçti", tone: "danger" },
};
const LATE: Readonly<Record<string, string>> = {
  work_order: "Termin geçti",
  customer_order: "Termin geçti",
  corrective_action: "Son günü geçti",
};

/** A record's state with what is wrong with it. */
const StatusCell = ({
  definition,
  field,
  row,
}: {
  readonly definition: AnyRecordDefinition;
  readonly field: string;
  readonly row: Row;
}): ReactElement => {
  const { options } = definition.fields[field] as Extract<
    FieldDef,
    { kind: "choice" }
  >;
  return (
    <Badges
      of={[
        statusOf(definition.id, options as never, row[field] as string),
        row["is_late"] === true && {
          label: LATE[definition.id] ?? "Gecikti",
          tone: "danger",
        },
        ...Object.entries(FLAGS).map(
          ([flag, status]) => row[flag] === true && status
        ),
      ]}
    />
  );
};

/** The fields whose value is a state with a colour. */
const STATES: ReadonlySet<string> = new Set(["status", "state", "result"]);
const NUMBERS: ReadonlySet<string> = new Set(["integer", "number"]);

const columnOf = (definition: AnyRecordDefinition, key: string): Column => {
  const field = definition.fields[key] as FieldDef;
  const listed = definition.list.columns.find((each) => each.field === key);
  const isMoney =
    field.kind === "number" &&
    (field.scale === "kurus" || field.scale === "price4");
  return {
    key,
    label: field.label as string,
    isAlwaysVisible: key === definition.title || STATES.has(key),
    isSortable: listed !== undefined && listed.sortable !== false,
    ...(isMoney ? { isMoney } : {}),
    ...(NUMBERS.has(field.kind) ? { isNumeric: true } : {}),
    render: (row) =>
      STATES.has(key) ? (
        <StatusCell definition={definition} field={key} row={row} />
      ) : (
        // What a field points at is read by its name, which its row carries; its id is no text.
        textOfField(field, row[field.kind === "ref" ? `${key}_name` : key], row)
      ),
  };
};

/** A typed text once the typing stops: a list is not searched at every key. */
const useSettled = (value: string, delay = 200): string => {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return settled;
};

const PAGE = 100;
const MOST = 1_000;

type Sort = { readonly field: string; readonly direction: "asc" | "desc" };
type Rows = {
  readonly rows: readonly Row[];
  readonly total: number;
  /** Nothing has been read yet: the page shows its skeleton. */
  readonly isLoading: boolean;
  readonly error: string | null;
  readonly reload: () => void;
  /** Reads the next page under the rows; undefined when all are there. */
  readonly more: (() => void) | undefined;
};

/** A record's rows as a list shows them: searched as the user types, a page longer on demand. */
const useRows = (
  channel: string,
  {
    filters = {},
    search = "",
    sort,
  }: {
    readonly search?: string;
    readonly filters?: Filters;
    readonly sort?: Sort | undefined;
  } = {}
): Rows => {
  const { call } = useEngine();
  const settled = useSettled(search.trim());
  const key = JSON.stringify([channel, settled, filters, sort]);
  const [asked, setAsked] = useState({ key, limit: PAGE });
  const limit = asked.key === key ? asked.limit : PAGE;
  const load = useLoad(
    () =>
      call<Page<Row>>(`${channel}:list`, {
        ...(settled === "" ? {} : { search: settled }),
        ...(sort === undefined ? {} : { sort }),
        filters,
        limit,
      }),
    [key, limit]
  );
  const rows = load.data?.rows ?? [];
  const total = load.data?.total ?? 0;
  return {
    rows,
    total,
    isLoading: load.isLoading && load.data === null,
    error: load.error,
    reload: load.reload,
    more:
      rows.length < total && limit < MOST
        ? () => setAsked({ key, limit: Math.min(limit + PAGE * 2, MOST) })
        : undefined,
  };
};

/** The line under a list that shows only its first rows, with the way to the next ones. */
const footerOf = ({
  more,
  rows,
  total,
}: Rows): ComponentProps<typeof ListPage>["footer"] => ({
  count:
    rows.length === total
      ? `${formatNumber(total)} kayıt`
      : `${formatNumber(total)} kayıttan ilk ${formatNumber(rows.length)} tanesi`,
  ...(more !== undefined
    ? {
        hint: (
          <Button
            type="button"
            variant={UIVariant.GHOST}
            size={UISize.SMALL}
            onClick={more}
          >
            Daha fazla göster
          </Button>
        ),
      }
    : rows.length < total
      ? { hint: "Aradığınızı bulmak için yukarıdan arayın." }
      : {}),
});

type TableProps = {
  readonly record: string;
  readonly label: string;
  readonly rows: readonly Row[];
  readonly columns: readonly ColumnSpec[];
  readonly onOpen?: ((row: Row) => void | Promise<void>) | undefined;
  readonly sort?: Sort | undefined;
  readonly onSort?: (sort: Sort) => void;
  readonly emptyMessage?: string;
  /** A cell was saved: the rows are read again. */
  readonly onChanged: () => void;
};

/** A record's rows as a table, each column from its definition or the page's own. */
const RecordTable = ({
  columns,
  emptyMessage,
  label,
  onChanged,
  onOpen,
  onSort,
  record,
  rows,
  sort,
}: TableProps): ReactElement => {
  const definition = useDefinition(record);
  const [first] = columns
    .map((spec) => (typeof spec === "string" ? spec : spec.key))
    .filter((key) => key !== "select");
  const cellOf = useCells(record, { first, onChanged, onOpen });
  return (
    <DataTable<Row>
      label={label}
      rows={rows}
      getRowKey={({ id }) => id}
      {...(emptyMessage === undefined ? {} : { emptyMessage })}
      {...(onOpen === undefined ? {} : { onRowActivate: onOpen })}
      {...(onSort === undefined
        ? {}
        : {
            onSort: (field, direction) =>
              onSort({
                field,
                direction: direction === "ascending" ? "asc" : "desc",
              }),
          })}
      columns={columns.map((spec) => {
        const column = cellOf(
          typeof spec === "string" ? columnOf(definition, spec) : spec
        );
        return {
          ...column,
          isSortable: onSort !== undefined && column.isSortable === true,
          ...(sort?.field === column.key
            ? {
                ariaSort:
                  sort.direction === "asc"
                    ? ("ascending" as const)
                    : ("descending" as const),
              }
            : {}),
        };
      })}
    />
  );
};

type FilterDef = NonNullable<AnyRecordDefinition["list"]["filters"]>[number];

/** Süz: the list's own filters; the ones its tab sets are not asked. */
const FilterDialog = ({
  definition,
  filters,
  onChosen,
  onClose,
}: {
  readonly definition: AnyRecordDefinition;
  readonly filters: Filters;
  readonly onChosen: (filters: Filters) => void;
  readonly onClose: () => void;
}): ReactElement => {
  const { terms } = useEngine();
  const options = useRefOptions();
  const [values, setValues] = useState<Filters>(filters);
  return (
    <WriteFormDialog
      isOpen
      isWrite={false}
      title="Süz"
      submitLabel="Uygula"
      size="compact"
      isDirty={false}
      onClose={onClose}
      onSubmit={() => onChosen(values)}
    >
      <div className="mfg-filters">
        <RecordFilters
          definition={definition}
          terms={recordTerms(definition, terms)}
          values={values as FilterValues}
          options={options}
          onChange={(id, value) =>
            setValues((before) =>
              value === null ? leaveOut(before, id) : { ...before, [id]: value }
            )
          }
        />
      </div>
    </WriteFormDialog>
  );
};

/** What a filter that is on says of itself. */
const useFilterWords = (
  definition: AnyRecordDefinition,
  filters: Filters
): readonly {
  readonly id: string;
  readonly group?: string;
  readonly label: string;
}[] => {
  const { call, recordOf } = useEngine();
  const listed = (definition.list.filters ?? []) as readonly FilterDef[];
  const on = Object.entries(filters).flatMap(([id, value]) => {
    const filter = listed.find((each) => each.id === id);
    return filter === undefined ? [] : [{ filter, id, value }];
  });
  const words = useLoad(
    () =>
      Promise.all(
        on.map(async ({ filter, id, value }) => {
          const label = filter.label as string;
          const field = definition.fields[filter.field] as FieldDef;
          if (filter.kind === "boolean")
            return value === true
              ? { id, label }
              : { id, group: label, label: "Hayır" };
          if (filter.kind === "date-range") {
            const { from, to } = value as {
              readonly from?: string | null;
              readonly to?: string | null;
            };
            const said = (each: string | null | undefined): string =>
              each === null || each === undefined ? "" : formatDate(each);
            return { id, group: label, label: `${said(from)} – ${said(to)}` };
          }
          const chosen = [value].flat() as readonly string[];
          const names = await Promise.all(
            chosen.map(async (each) => {
              if (field.kind !== "ref") return textOfField(field, each, {});
              const { channel, title } = recordOf(
                field.record
              ) as AnyRecordDefinition;
              return (await call<Row>(`${channel}:get`, each))[title] as string;
            })
          );
          return { id, group: label, label: names.join(", ") };
        })
      ),
    [definition.id, JSON.stringify(filters)]
  );
  return words.data ?? [];
};

type Action = NonNullable<ComponentProps<typeof ListPage>["primaryAction"]>;

type RecordListProps = {
  readonly frame: Frame;
  readonly record: string;
  readonly label: string;
  readonly columns: readonly ColumnSpec[];
  /** What the tab itself lists; not asked in Süz. */
  readonly fixed?: Filters;
  /** The order the list opens in, when it is not the record's own. */
  readonly order?: Sort | undefined;
  /** The filters the list opens with (a tile of Bugün). */
  readonly filters?: Filters | undefined;
  readonly placeholder: string;
  readonly empty: { readonly title: string; readonly description?: string };
  readonly add?: Action | undefined;
  /** The empty list does not offer `add` (it is not what makes a row of this list). */
  readonly isAddElsewhere?: boolean;
  readonly onOpen?: (row: Row, reload: () => void) => void | Promise<void>;
  /** The filters of the definition this list does not offer. */
  readonly without?: readonly string[];
  /** The last column: what is done with one row. */
  readonly rowAction?: (row: Row, reload: () => void) => ReactNode;
  /** The buttons of a row stand after this many columns, not after the last: a long list would scroll them away. */
  readonly actionAt?: number;
  /** What is done with the rows that are ticked. */
  readonly onChosen?: {
    readonly label: string;
    readonly run: (rows: readonly Row[]) => void;
  };
  /** Dialogs of the page, given the list to read again. */
  readonly children?: (reload: () => void) => ReactNode;
};

const checkboxes = (
  rows: readonly Row[],
  title: string,
  keys: ReadonlySet<string>,
  setKeys: (keys: ReadonlySet<string>) => void
): Column => {
  const count = rows.filter(({ id }) => keys.has(id)).length;
  return {
    key: "select",
    title: "Seç",
    isAlwaysVisible: true,
    isPrintHidden: true,
    label: (
      <TableCheckbox
        label="Hepsini seç"
        checked={rows.length > 0 && count === rows.length}
        isIndeterminate={count > 0 && count < rows.length}
        onChange={() =>
          setKeys(
            count === rows.length
              ? new Set()
              : new Set(rows.map(({ id }) => id))
          )
        }
      />
    ),
    render: (row) => (
      <TableCheckbox
        label={`Seç: ${row[title] as string}`}
        checked={keys.has(row.id)}
        onChange={() => {
          const next = new Set(keys);
          if (!next.delete(row.id)) next.add(row.id);
          setKeys(next);
        }}
        onClick={(event) => event.stopPropagation()}
      />
    ),
  };
};

/**
 * The tabs of a page whose open list is narrowed: the open one counts what is under it. One that
 * carries no count gets none here: it would be wider while it is open, and move the others.
 */
const narrowed = ({ tabs }: Frame, total: number): Pick<Frame, "tabs"> =>
  tabs === undefined
    ? {}
    : {
        tabs: {
          ...tabs,
          items: tabs.items.map((item) =>
            item.id === tabs.activeId && "count" in item
              ? { ...item, count: total }
              : item
          ),
        },
      };

/** A list page of a record: its tab, its search, Süz, the sorted table and the empty state. */
const RecordList = ({
  actionAt,
  add,
  children,
  columns,
  empty,
  filters: opened = {},
  fixed = {},
  frame,
  isAddElsewhere = false,
  label,
  onChosen,
  onOpen,
  order,
  placeholder,
  record,
  rowAction,
  without = [],
}: RecordListProps): ReactElement => {
  const definition = useDefinition(record);
  const [search, setSearch] = useTabState(`search:${record}`, "");
  const navigation = useNavigation<Route>();
  const [filters, keepFilters] = useTabState<Filters>(
    `filters:${record}`,
    opened
  );
  /** Narrowed otherwise, the page is no longer the one a figure opened: that opens it anew. */
  const setFilters = (next: Filters): void => {
    keepFilters(next);
    const { route } = navigation;
    if ("filters" in route) {
      navigation.replace(leaveOut(route, "filters") as Route);
    }
  };
  const [sort, setSort] = useState<Sort | undefined>(order);
  const [isFiltering, setFiltering] = useState(false);
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const offered = {
    ...definition,
    list: {
      ...definition.list,
      filters: ((definition.list.filters ?? []) as readonly FilterDef[]).filter(
        ({ id }) => !(id in fixed) && !without.includes(id)
      ),
    },
  } as AnyRecordDefinition;
  const words = useFilterWords(definition, filters);
  const list = useRows(definition.channel as string, {
    search,
    sort,
    filters: { ...filters, ...fixed },
  });
  const chosen = list.rows.filter(({ id }) => keys.has(id));
  const isFiltered = search !== "" || Object.keys(filters).length > 0;
  return (
    <>
      <ListPage
        {...frame}
        {...(isFiltered && !list.isLoading ? narrowed(frame, list.total) : {})}
        {...(add === undefined ? {} : { primaryAction: add })}
        search={{ value: search, onChange: setSearch, placeholder }}
        {...((offered.list.filters?.length ?? 0) === 0
          ? {}
          : { onOpenFilter: () => setFiltering(true) })}
        isLoading={list.isLoading}
        error={list.error}
        onRetry={list.reload}
        isEmpty={list.rows.length === 0}
        // The filters that are on stand over the rows, each with its own way off: the toolbar
        // does not say them again. An empty list offers to take them all off.
        isFiltered={isFiltered && list.rows.length === 0}
        onClearFilter={() => {
          setSearch("");
          setFilters({});
        }}
        empty={{
          ...empty,
          ...(add === undefined || isAddElsewhere ? {} : { action: add }),
        }}
        footer={footerOf(list)}
      >
        {words.length === 0 ? null : (
          <div className="mfg-chosen">
            <AppliedFilters
              className="mfg-chosen__filters"
              filters={words.map(({ id, ...word }) => ({
                key: id,
                ...word,
                onRemove: () => setFilters(leaveOut(filters, id)),
              }))}
            />
          </div>
        )}
        {onChosen === undefined || chosen.length === 0 ? null : (
          <div className="mfg-chosen">
            <Text>{`${String(chosen.length)} seçildi`}</Text>
            <Button
              type="button"
              variant={UIVariant.SECONDARY}
              size={UISize.SMALL}
              onClick={() => onChosen.run(chosen)}
            >
              {onChosen.label}
            </Button>
          </div>
        )}
        <RecordTable
          record={record}
          label={label}
          rows={list.rows}
          sort={sort}
          onSort={setSort}
          onChanged={list.reload}
          onOpen={
            onOpen === undefined ? undefined : (row) => onOpen(row, list.reload)
          }
          columns={[
            ...(onChosen === undefined
              ? []
              : [checkboxes(list.rows, definition.title, keys, setKeys)]),
            ...columns.slice(0, actionAt),
            ...(rowAction === undefined
              ? []
              : [
                  {
                    key: "actions",
                    srLabel: "İşlem",
                    align: "end" as const,
                    isPrintHidden: true,
                    render: (row: Row) => rowAction(row, list.reload),
                  },
                ]),
            ...(actionAt === undefined ? [] : columns.slice(actionAt)),
          ]}
        />
      </ListPage>
      {isFiltering ? (
        <FilterDialog
          definition={offered}
          filters={filters}
          onClose={() => setFiltering(false)}
          onChosen={(next) => {
            setFilters(next);
            setFiltering(false);
          }}
        />
      ) : null}
      {children?.(list.reload)}
    </>
  );
};

type TabSpec = {
  readonly id: string;
  readonly label: string;
  /** What it counts: a record's channel with the filters of the tab; none: not counted. */
  readonly record?: string;
  readonly filters?: Filters;
  /** An operation that answers rows instead. */
  readonly rows?: string;
};

/** The tabs of a page with how much each holds, and which one is open. */
const useTabs = <Id extends string>({
  items,
  onChange,
  tab,
  testId,
  title,
}: {
  readonly title: string;
  readonly testId: string;
  readonly items: readonly (TabSpec & { readonly id: Id })[];
  readonly tab: string | undefined;
  readonly onChange: (id: string) => void;
}): {
  readonly current: Id;
  readonly frame: Frame;
  readonly filters: Filters;
  /** Counts again, after a write on a tab. */
  readonly recount: () => void;
} => {
  const { call } = useEngine();
  const counts = useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          items.map(async ({ filters = {}, id, record, rows }) => [
            id,
            record !== undefined
              ? (await call<Page<Row>>(`${record}:list`, { filters, limit: 1 }))
                  .total
              : rows === undefined
                ? undefined
                : (await call<readonly unknown[]>(rows)).length,
          ])
        )
      ) as Readonly<Record<string, number | undefined>>,
    [testId]
  );
  const open =
    items.find(({ id }) => id === tab) ?? (items[0] as (typeof items)[0]);
  return {
    current: open.id,
    filters: open.filters ?? {},
    recount: counts.reload,
    frame: {
      title,
      testId,
      tabs: {
        activeId: open.id,
        onChange,
        items: items.map(({ id, label, record, rows }) => ({
          id,
          label,
          ...(record === undefined && rows === undefined
            ? {}
            : { count: counts.data?.[id] ?? null }),
        })),
      },
    },
  };
};

export type { Column, ColumnSpec, Frame };
export { RecordList, RecordTable, StatusCell, useRows, useTabs };
