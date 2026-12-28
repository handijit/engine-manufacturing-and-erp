import { ProgramRefusalError } from "@handijitcom/app-kit";
import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import {
  LeaveQuestion,
  useReadOnly,
  WriteButton,
} from "@handijitcom/app-kit/react";
import {
  createRecordClient,
  recordTerms,
  useRecordCells,
  valuesToSave,
} from "@handijitcom/app-kit/records";
import type {
  AnyRecordDefinition,
  RefOption,
} from "@handijitcom/app-kit/records";
import { toast, UISize, UIVariant } from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import { useDraftRows } from "@handijitcom/ui/table-cells";
import type { ReactElement, ReactNode, RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { refusal, useDefinition } from "./kit";
import type { Row } from "./kit";
import { actions, Lines, RowButton } from "./parts";

/** A line of a record as its table draws it: where it stands is its id. */
type Line = Readonly<Record<string, unknown>> & { readonly id: string };
type Values = Readonly<Record<string, unknown>>;

/** How many choices of a reference a search lists. */
const OPTIONS = 20;
const MOVED_ON = "Satırlar bu arada değişti. Yeniden deneyin.";

const lineOf = (values: Values, index: number): Line => ({
  ...values,
  id: String(index),
});

/** A cell's client answers with its refusal, whose sentence and field the cell then says. */
const answered = async (work: () => Promise<Values>): Promise<never> => {
  try {
    return { ok: true, row: await work() } as never;
  } catch (error) {
    if (!(error instanceof ProgramRefusalError)) throw error;
    const { code, fields, message } = error;
    return { ok: false, code, fields, message } as never;
  }
};

/** The new lines of a page's table, seen by what the page does next. */
type OpenLines = {
  readonly settleRef: RefObject<(() => Promise<boolean>) | null>;
  readonly onOpen: (isOpen: boolean) => void;
};
/**
 * What is typed in a table's new lines goes with the page's own steps: `keep` adds a line that is
 * complete and answers whether the step may go on; a line that is not stays, said so.
 */
const useOpenLines = (): {
  readonly lines: OpenLines;
  readonly keep: () => Promise<boolean>;
  /** Asks before another page is opened over a line. */
  readonly question: ReactNode;
} => {
  const settleRef = useRef<(() => Promise<boolean>) | null>(null);
  const [isOpen, onOpen] = useState(false);
  return {
    lines: { settleRef, onOpen },
    keep: async () => {
      const isKept = (await settleRef.current?.()) ?? true;
      if (!isKept)
        toast.error("Tabloda bitmemiş satır var. Tamamlayın ya da çıkarın.");
      return isKept;
    },
    question: <LeaveQuestion isDirty={isOpen} />,
  };
};

type RowsTableProps = {
  readonly open: OpenLines;
  readonly record: string;
  /** The whole record, as its `get` answers it. */
  readonly row: Row;
  /** Its field of lines. */
  readonly field: string;
  readonly title: string;
  readonly empty: string;
  /** The button that adds a line ("Ürün ekle"). */
  readonly add: string;
  /** What a line says about one of its columns; a column of the field takes its cell by its key. */
  readonly columns: readonly DataTableColumn<Line>[];
  /** The name of the record a line's reference points at. */
  readonly nameOf: (key: string, id: string) => string | undefined;
  /** A new line, and what it still wants before it is saved. */
  readonly blank: Values;
  readonly missing: (line: Values) => string | null;
  readonly onChanged: () => void;
  readonly rowActions?: (line: Line) => ReactNode;
};

/**
 * The lines of a record that is open to change, edited in the table itself: each cell, a new line
 * and a line taken away write the whole record, as its form does.
 */
const RowsTable = ({
  add,
  blank,
  columns,
  empty,
  field,
  missing,
  nameOf,
  onChanged,
  open,
  record,
  row,
  rowActions,
  title,
}: RowsTableProps): ReactElement => {
  const { call, client, recordOf, terms } = useEngine();
  const definition = useDefinition(record);
  const lines = definition.fields[field];
  if (lines?.kind !== "rows")
    throw new Error(`"${field}" is not a table of "${record}"`);
  const isReadOnly = useReadOnly() !== null;
  const { channel } = definition;

  // What was just saved stands on the page until the record is read again.
  const [saved, setSaved] = useState<{
    readonly over: Row;
    readonly lines: readonly Values[];
  } | null>(null);
  const shown =
    saved?.over === row ? saved.lines : (row[field] as readonly Values[]);
  const seen = useRef({ row, version: row.version });
  useEffect(() => {
    seen.current = { row, version: row.version };
  }, [row]);
  /** What a line keeps: the columns of the field. */
  const picked = (line: Values): Values =>
    Object.fromEntries(
      Object.keys(lines.columns).map((key) => [key, line[key] ?? null])
    );
  /** One write at a time, over the lines the one before it left. */
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const write = (
    change: (before: readonly Values[]) => readonly Values[]
  ): Promise<Row> => {
    const turn = last.current.then(async () => {
      const now = await call<Row>(`${channel}:get`, row.id);
      if (now.version !== seen.current.version) {
        onChanged();
        throw refusal(MOVED_ON);
      }
      const next = change(now[field] as readonly Values[]);
      const answer = await call<Row>(`${channel}:save`, {
        ...valuesToSave(definition, { ...now, [field]: next }),
        id: now.id,
        version: now.version,
      });
      seen.current = { ...seen.current, version: answer.version };
      setSaved({ over: seen.current.row, lines: next });
      onChanged();
      return answer;
    });
    last.current = turn.catch(() => undefined);
    return turn;
  };

  /** The names chosen here, until the record is read again with them. */
  const [chosen, setChosen] = useState<ReadonlyMap<string, string>>(new Map());
  const named = (line: Line): Line => ({
    ...line,
    ...Object.fromEntries(
      Object.entries(lines.columns).flatMap(([key, column]) => {
        const id = line[key];
        return column.kind === "ref" && typeof id === "string"
          ? [[`${key}__display`, nameOf(key, id) ?? chosen.get(id)]]
          : [];
      })
    ),
  });
  const cells = useRecordCells<Line>({
    // The columns of the field are a record's fields to its cells; none of them is its name.
    definition: {
      ...definition,
      class: "main",
      fields: lines.columns,
      title: "",
      rules: undefined,
    } as unknown as AnyRecordDefinition,
    terms: recordTerms(definition, terms),
    client: {
      get: (id) =>
        answered(async () => {
          const now = await call<Row>(`${channel}:get`, row.id);
          const line = (now[field] as readonly Values[])[Number(id)] ?? {};
          return named(lineOf(line, Number(id)));
        }),
      save: (values) =>
        answered(async () => {
          const typed = picked(values);
          await write((before) =>
            before.map((line, index) =>
              String(index) === values.id ? { ...line, ...typed } : line
            )
          );
          return { ...typed, id: values.id, version: 0 };
        }),
    },
    options: async (target, search): Promise<RefOption[]> => {
      const definitionOf = recordOf(target) as AnyRecordDefinition;
      const page = (await createRecordClient(definitionOf, client.answer).list({
        search,
        limit: OPTIONS,
      })) as { readonly rows: readonly Row[] };
      const found = page.rows.map((each) => ({
        value: each.id,
        label: String(each[definitionOf.title] ?? ""),
      }));
      setChosen(
        (before) =>
          new Map([
            ...before,
            ...found.map(({ label, value }) => [value, label] as const),
          ])
      );
      return found;
    },
  });

  const drafts = useDraftRows<Line>({
    blank: () => lineOf(blank, -1),
    missing: (line) => missing(line),
    onSave: async (line) => {
      try {
        await write((before) => [...before, picked(line)]);
        return null;
      } catch (error) {
        return sayError(error);
      }
    },
  });
  const { onOpen, settleRef } = open;
  const { hasUnsaved } = drafts;
  useEffect(() => {
    settleRef.current = drafts.settle;
  });
  useEffect(
    () => () => {
      settleRef.current = null;
    },
    [settleRef]
  );
  useEffect(() => {
    onOpen(hasUnsaved);
    return () => onOpen(false);
  }, [hasUnsaved, onOpen]);
  const [problem, setProblem] = useState<string | null>(null);
  const remove = async ({ id }: Line): Promise<void> => {
    try {
      setProblem(null);
      await write((before) =>
        before.filter((_, index) => String(index) !== id)
      );
    } catch (error) {
      setProblem(sayError(error));
    }
  };

  return (
    <Lines<Line>
      title={title}
      rows={shown.map((line, index) => named(lineOf(line, index)))}
      keyOf={({ id }) => id}
      empty={empty}
      toolbar={
        <WriteButton
          type="button"
          size={UISize.SMALL}
          variant={UIVariant.SECONDARY}
          onClick={drafts.add}
        >
          {add}
        </WriteButton>
      }
      {...(problem === null
        ? {}
        : { footer: <span role="alert">{problem}</span> })}
      draftRows={drafts}
      columns={[
        ...columns.map((column) =>
          column.edit !== undefined || column.readOnly !== undefined
            ? column
            : { ...column, ...cells(column.key) }
        ),
        ...(isReadOnly
          ? []
          : [
              actions<Line>((line) => (
                <>
                  {rowActions?.(line)}
                  <RowButton
                    aria-label={`Çıkar: ${String(Number(line.id) + 1)}. satır`}
                    onClick={() => remove(line)}
                  >
                    Çıkar
                  </RowButton>
                </>
              )),
            ]),
      ]}
    />
  );
};

export type { Line, OpenLines, Values };
export { RowsTable, useOpenLines };
