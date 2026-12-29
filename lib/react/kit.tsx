import { ProgramRefusalError } from "@handijitcom/app-kit";
import {
  ProgramRecordDialog,
  sayError,
  useEngine,
  useLoad,
  useTakenBack,
} from "@handijitcom/app-kit/program-react";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import { WriteButton } from "@handijitcom/app-kit/react";
import type { RecordPage } from "@handijitcom/app-kit/react";
import {
  Combobox,
  ConfirmDialog,
  Field,
  formatDate,
  formatDateTime,
  formatMoney,
  formatNumber,
  formatPercent,
  formatPhone,
  RecordLink,
  StatusBadge,
  toast,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { FieldChildProps } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useRef, useState } from "react";
import { createPortal } from "react-dom";

/** 1 in `Qty4` and one lira in `Price4`. */
const ONE = 10_000;
const NONE = "–";

/** A page's own "no", said in its words: `sayError` keeps the sentence of a refusal alone. */
const refusal = (message: string): ProgramRefusalError =>
  new ProgramRefusalError({ ok: false, code: "INVALID", message });

type Row = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
};
type Page<Each> = {
  readonly rows: readonly Each[];
  readonly total: number;
  readonly nextCursor?: string | null;
};
type Filters = Readonly<Record<string, unknown>>;
/** Every row of a record's list, read to its end: what is worked with, not only shown. */
const everyRow = async <Each,>(
  call: ReturnType<typeof useEngine>["call"],
  channel: string,
  query: Readonly<Record<string, unknown>>
): Promise<readonly Each[]> => {
  const rows: Each[] = [];
  let cursor: string | null = null;
  do {
    const page: Page<Each> = await call<Page<Each>>(`${channel}:list`, {
      ...query,
      limit: 1_000,
      ...(cursor === null ? {} : { cursor }),
    });
    rows.push(...page.rows);
    cursor = page.nextCursor ?? null;
  } while (cursor !== null);
  return rows;
};
/** The values without one of them. */
const without = <Value,>(
  values: Readonly<Record<string, Value>>,
  key: string
): Readonly<Record<string, Value>> =>
  Object.fromEntries(Object.entries(values).filter(([each]) => each !== key));
type Tone = NonNullable<ComponentProps<typeof StatusBadge>["tone"]>;
type Status = { readonly label: string; readonly tone: Tone };

/** The colour of each state (program-docs ux/manufacturing-and-erp.md section 2), by record. */
const TONES: Readonly<Record<string, Readonly<Record<string, Tone>>>> = {
  work_order: {
    draft: "neutral",
    released: "info",
    in_progress: "info",
    completed: "success",
    closed: "neutral",
    cancelled: "neutral",
  },
  operation: {
    waiting: "warning",
    ready: "warning",
    paused: "warning",
    running: "info",
    outsourced: "info",
    done: "success",
  },
  customer_order: {
    draft: "neutral",
    open: "warning",
    in_production: "info",
    ready: "info",
    shipped: "success",
    closed: "neutral",
    cancelled: "neutral",
  },
  purchase_order: {
    draft: "neutral",
    waiting: "warning",
    partly: "info",
    received: "success",
    closed: "neutral",
    cancelled: "neutral",
  },
  shipment: { posted: "success", cancelled: "neutral" },
  supplier_return: { posted: "success", cancelled: "neutral" },
  receipt: { posted: "success", cancelled: "neutral" },
  recipe: {
    draft: "neutral",
    scheduled: "info",
    current: "success",
    old: "neutral",
  },
  lot: {
    quarantine: "warning",
    released: "success",
    blocked: "danger",
    empty: "neutral",
  },
  package: { open: "warning", closed: "info", shipped: "success" },
  outsource_job: {
    sent: "info",
    partly_returned: "warning",
    returned: "success",
    cancelled: "neutral",
  },
  inspection: { pending: "warning", passed: "success", failed: "danger" },
  nonconformity: { open: "warning", decided: "info", closed: "neutral" },
  corrective_action: { open: "warning", done: "warning", closed: "success" },
  equipment: {
    faulty: "danger",
    due: "danger",
    upcoming: "warning",
    working: "success",
    shelf: "neutral",
    retired: "neutral",
  },
};

/** A state as a badge says it; the field's own word for its value. */
const statusOf = (
  record: string,
  options: readonly { readonly value: string; readonly label: string }[],
  value: string
): Status => ({
  label: options.find((option) => option.value === value)?.label ?? value,
  tone: TONES[record]?.[value] ?? "neutral",
});
const Badge = ({ label, tone }: Status): ReactElement => (
  <StatusBadge tone={tone}>{label}</StatusBadge>
);
/** Several badges beside each other: a state and what is wrong with it. */
const Badges = ({
  of,
}: {
  readonly of: readonly (Status | false)[];
}): ReactElement => (
  <span className="mfg-badges">
    {of.map((status) =>
      status === false ? null : <Badge key={status.label} {...status} />
    )}
  </span>
);

/** A `Qty4` with its unit: "12,5 kg". */
const quantity = (value: number, unit?: unknown): string =>
  `${formatNumber(value / ONE, 4)}${typeof unit === "string" && unit !== "" ? ` ${unit}` : ""}`;
/** A `Price4` as an amount; "–" for none. */
const price = (value: number | null | undefined): string =>
  value === null || value === undefined
    ? NONE
    : formatMoney(Math.round(value / 100));
/** A price as a table shows it: nothing written where none was given. */
const amount = (value: number | null): string =>
  value === null || value === 0 ? NONE : price(value);
/** A day, an instant or a word as the page shows it; "–" for none. */
const day = (value: unknown): string =>
  typeof value === "string" && value !== "" ? formatDate(value) : NONE;
const instant = (value: unknown): string =>
  typeof value === "string" && value !== "" ? formatDateTime(value) : NONE;

type FieldLike = AnyRecordDefinition["fields"][string];

/** A stored value as text, by its field's kind; a quantity takes its unit from the row. */
const textOfField = (
  field: FieldLike,
  value: unknown,
  row: Filters
): string => {
  if (value === null || value === undefined || value === "") return NONE;
  switch (field.kind) {
    case "date":
      return day(value);
    case "instant":
      return instant(value);
    case "phone":
      return formatPhone(value as string);
    case "boolean":
      return value === true ? "Evet" : "Hayır";
    case "integer":
      return formatNumber(value as number);
    case "choice":
      return (
        field.options.find((option) => option.value === value)?.label ??
        (value as string)
      ).toString();
    case "number":
      switch (field.scale) {
        case "kurus":
          return formatMoney(value as number);
        case "price4":
          return price(value as number);
        case "pct2":
          return formatPercent((value as number) / 100);
        default:
          return quantity(value as number, row["unit"]);
      }
    default:
      return value as string;
  }
};

/** A record's definition, which every screen of a record is drawn from. */
const useDefinition = (record: string): AnyRecordDefinition => {
  const { recordOf } = useEngine();
  return recordOf(record) as AnyRecordDefinition;
};

/** The facts of a card: as many beside each other as fit, so all are read at once. */
const FactGrid = ({
  children,
}: {
  readonly children: ReactNode;
}): ReactElement => <dl className="mfg-facts">{children}</dl>;

/** A fact: its name over its value, "–" when there is none; a wide one has its own line. */
const Fact = ({
  isWide = false,
  label,
  onOpen,
  value,
}: {
  readonly label: string;
  readonly value: ReactNode;
  readonly onOpen?: (() => void) | undefined;
  readonly isWide?: boolean;
}): ReactElement => {
  const said = value === null || value === "" ? NONE : value;
  return (
    <div
      className={
        isWide ? "mfg-facts__fact mfg-facts__fact--wide" : "mfg-facts__fact"
      }
    >
      <dt>{label}</dt>
      <dd>
        {onOpen === undefined ? (
          said
        ) : (
          <RecordLink onOpen={onOpen}>{said}</RecordLink>
        )}
      </dd>
    </div>
  );
};

/** What a record says of itself, field by field, in the words of its definition. */
const Facts = ({
  fields,
  links = {},
  record,
  row,
  children,
}: {
  readonly record: string;
  readonly row: Row;
  readonly fields: readonly string[];
  /** What opens the page of a record a field names. */
  readonly links?: Readonly<Record<string, (() => void) | undefined>>;
  readonly children?: ReactNode;
}): ReactElement => {
  const definition = useDefinition(record);
  return (
    <FactGrid>
      {fields.map((key) => {
        const field = definition.fields[key] as FieldLike;
        return (
          <Fact
            key={key}
            label={field.label as string}
            value={textOfField(field, row[key], row)}
            onOpen={row[key] === null ? undefined : links[key]}
            isWide={
              field.kind === "text" &&
              field.multiline === true &&
              row[key] !== null
            }
          />
        );
      })}
      {children}
    </FactGrid>
  );
};

type RunOptions = {
  /** What is said when it is done ("Fiyatlar değişti."). */
  readonly done?: string | undefined;
  /** Offers "Geri al" in the message; what is read again after it. */
  readonly onUndone?: (() => void) | undefined;
};

/**
 * Does a write and says that it is done. "Geri al" beside the message takes back that write and no
 * other; a write that changed nothing offers none.
 */
const useWrite = (): (<T>(
  channel: string,
  input?: unknown,
  options?: RunOptions
) => Promise<T>) => {
  const { call } = useEngine();
  // The message stays while the user goes on: whatever screen is open then shows what is there.
  const takenBack = useTakenBack();
  const lastStep = async (): Promise<number | null> =>
    (await call<{ step: number } | null>("core.undo.peek"))?.step ?? null;
  const undo = async (step: number, onUndone: () => void): Promise<void> => {
    try {
      const { label } = await call<{ label: string }>("core.undo", { step });
      toast.success(`Geri alındı: ${label}.`);
      onUndone();
      takenBack();
    } catch (error) {
      toast.error(sayError(error));
    }
  };
  return async <T,>(
    channel: string,
    input?: unknown,
    { done, onUndone }: RunOptions = {}
  ) => {
    const before = onUndone === undefined ? null : await lastStep();
    const answer = await call<T>(channel, input);
    const step = onUndone === undefined ? null : await lastStep();
    if (done !== undefined)
      toast.success(
        done,
        onUndone === undefined || step === null || step === before
          ? {}
          : {
              action: {
                label: "Geri al",
                onClick: () => void undo(step, onUndone),
              },
            }
      );
    return answer;
  };
};

/**
 * Runs a write from a button: one at a time, its refusal said in a message, its result returned
 * (undefined when it was refused).
 */
const useRun = (): (<T>(
  channel: string,
  input?: unknown,
  options?: RunOptions
) => Promise<T | undefined>) => {
  const write = useWrite();
  const running = useRef(false);
  return async <T,>(
    channel: string,
    input?: unknown,
    options: RunOptions = {}
  ) => {
    if (running.current) return undefined;
    running.current = true;
    try {
      return await write<T>(channel, input, options);
    } catch (error) {
      toast.error(sayError(error));
      return undefined;
    } finally {
      running.current = false;
    }
  };
};

/** Says what an operation warns of though it did what was asked. */
const sayWarnings = (warnings: readonly string[] | undefined): void => {
  for (const warning of warnings ?? []) toast.warning(warning);
};

/** A page while its record is read, or why it could not be. */
const loadingRecord = ({
  back,
  load,
  title,
}: {
  readonly title: string;
  readonly back: ComponentProps<typeof RecordPage>["back"];
  readonly load: Pick<
    ReturnType<typeof useLoad>,
    "error" | "isLoading" | "reload"
  >;
}): Pick<
  ComponentProps<typeof RecordPage>,
  "back" | "error" | "isLoading" | "onRetry" | "tabs" | "title"
> => ({
  title,
  ...(back === undefined ? {} : { back }),
  isLoading: load.isLoading,
  error: load.error,
  onRetry: load.reload,
  tabs: [{ id: "summary", label: "Özet", content: null }],
});

type Named = Readonly<Record<string, unknown>> & { readonly id: string };

/** What may be written without leaving the form that asks for it. */
type Added = {
  readonly record: string;
  readonly label: string;
  readonly fields: readonly string[];
  readonly initial: Filters;
};
const CONTACT_LABEL: Readonly<Record<string, string>> = {
  customer: "Yeni müşteri",
  supplier: "Yeni tedarikçi",
  subcontractor: "Yeni fason firması",
};
const addedOf = (
  channel: string,
  filters: Filters | undefined
): Added | null => {
  const first = (key: string): string | undefined =>
    (filters?.[key] as readonly string[] | undefined)?.[0];
  switch (channel) {
    case "party.contact": {
      const kind = first("kind") ?? "customer";
      return {
        record: "contact",
        label: CONTACT_LABEL[kind] as string,
        fields: ["name", "phone"],
        initial: { kind },
      };
    }
    case "catalog.product":
      return {
        record: "product",
        label: "Yeni ürün",
        fields: ["name", "type", "unit", "opening_stock"],
        initial: { type: first("type") ?? "finished" },
      };
    case "staff.employee":
      return {
        record: "employee",
        label: "Yeni çalışan",
        fields: ["name"],
        initial: {},
      };
    default:
      return null;
  }
};

/** "Yeni müşteri" under an empty choice: the card is opened over the form and chosen in it. */
const AddRecord = ({
  added: { fields, initial, label, record },
  onAdded,
  typed,
}: {
  readonly added: Added;
  /** What was looked for last: the new card starts with it. */
  readonly typed: string;
  readonly onAdded: (row: Named) => void;
}): ReactElement => {
  const [isOpen, setOpen] = useState(false);
  return (
    // Its submit is not the form's, in whose tree it stands for React.
    <span onSubmit={(event) => event.stopPropagation()}>
      <WriteButton
        type="button"
        variant={UIVariant.GHOST}
        size={UISize.SMALL}
        isNew
        onClick={() => setOpen(true)}
      >
        {label}
      </WriteButton>
      {/* On the page itself: a form cannot stand in another form. */}
      {isOpen &&
        createPortal(
          <ProgramRecordDialog
            record={record}
            title={label}
            fields={fields}
            initial={typed === "" ? initial : { ...initial, name: typed }}
            onClose={() => setOpen(false)}
            onSaved={(row) => {
              setOpen(false);
              onAdded(row as Named);
            }}
          />,
          document.body
        )}
    </span>
  );
};

/** A question a step waits for: `ask` answers whether the user said yes. */
const useQuestion = (): {
  readonly ask: (sentence: string, confirmLabel: string) => Promise<boolean>;
  readonly question: ReactNode;
} => {
  const [asked, setAsked] = useState<{
    readonly sentence: string;
    readonly confirmLabel: string;
    readonly answer: (isYes: boolean) => void;
  } | null>(null);
  const answer = (isYes: boolean): void => {
    asked?.answer(isYes);
    setAsked(null);
  };
  return {
    ask: (sentence, confirmLabel) =>
      new Promise((resolve) => {
        setAsked({ sentence, confirmLabel, answer: resolve });
      }),
    question:
      asked === null ? null : (
        <ConfirmDialog
          isOpen
          title="Emin misiniz?"
          description={asked.sentence}
          confirmLabel={asked.confirmLabel}
          onClose={() => answer(false)}
          onConfirm={() => answer(true)}
        />
      ),
  };
};

type RecordBoxProps = {
  readonly label: string;
  /** The record's channels ("catalog.product"). */
  readonly channel: string;
  readonly filters?: Filters | undefined;
  readonly value: string | null;
  /** The chosen row whole: a screen reads its unit or its price too. */
  readonly onChange: (id: string | null, row: Named | null) => void;
  readonly control: FieldChildProps;
  readonly searchPlaceholder?: string | undefined;
  readonly isClearable?: boolean;
  /** False: only what is there may be chosen. */
  readonly isAddable?: boolean;
  readonly testId?: string;
};

/** Picks a record by typing: the engine searches, twenty rows at a time. */
const RecordBox = ({
  channel,
  control,
  filters,
  isAddable = true,
  isClearable = false,
  label,
  onChange,
  searchPlaceholder = "Yazıp arayın",
  testId,
  value,
}: RecordBoxProps): ReactElement => {
  const { call } = useEngine();
  const { title } = useDefinition(channel);
  // The box waits for the typing to pause by itself, and Enter waits for this very text's answer.
  const [search, setSearch] = useState("");
  const [typed, setTyped] = useState("");
  const [chosen, setChosen] = useState<Named | null>(null);
  const list = useLoad(
    () =>
      call<Page<Named>>(`${channel}:list`, {
        ...(search === "" ? {} : { search }),
        ...(filters === undefined ? {} : { filters }),
        limit: 20,
      }),
    [channel, search, JSON.stringify(filters)]
  );
  const known = useLoad(
    () =>
      value === null || chosen?.id === value
        ? Promise.resolve(null)
        : call<Named>(`${channel}:get`, value),
    [channel, value]
  );
  const rows = list.data?.rows ?? [];
  const shown = chosen?.id === value ? chosen : known.data;
  const options = [
    ...(value !== null && shown !== null && !rows.some(({ id }) => id === value)
      ? [shown]
      : []),
    ...rows,
  ];
  const choose = (id: string | null, row: Named | null): void => {
    setChosen(row);
    onChange(id, row);
  };
  const added = isAddable ? addedOf(channel, filters) : null;
  const box = (
    <Combobox
      {...control}
      label={label}
      labels={{
        placeholder: "Seçin",
        searchPlaceholder,
        emptyMessage: "Bu adla kayıt yok.",
        clearLabel: "Temizle",
      }}
      options={options.map((row) => ({
        value: row.id,
        label: row[title] as string,
      }))}
      value={value}
      isClearable={isClearable}
      onSearch={(text) => {
        setSearch(text.trim());
        if (text.trim() !== "") setTyped(text.trim());
      }}
      isLoading={list.isLoading}
      onChange={(id) => {
        choose(id, options.find((each) => each.id === id) ?? null);
      }}
      {...(testId === undefined ? {} : { testId })}
    />
  );
  return added === null || value !== null ? (
    box
  ) : (
    <div className="mfg-pick">
      {box}
      <AddRecord
        added={added}
        typed={typed}
        onAdded={(row) => choose(row.id, row)}
      />
    </div>
  );
};

/** The same in a field of its own. */
const RecordPicker = ({
  error,
  hint,
  isRequired = false,
  ...box
}: Omit<RecordBoxProps, "control"> & {
  readonly isRequired?: boolean;
  readonly error?: string | undefined;
  readonly hint?: string;
}): ReactElement => (
  <Field
    label={box.label}
    isRequired={isRequired}
    {...(error === undefined ? {} : { error })}
    {...(hint === undefined ? {} : { hint })}
  >
    {(control) => <RecordBox {...box} control={control} />}
  </Field>
);

/** The kinds of firm each side of the trade is chosen from. */
const CUSTOMERS = { kind: ["customer"] } as const;
const SUPPLIERS = { kind: ["supplier", "subcontractor"] } as const;
const SUBCONTRACTORS = { kind: ["subcontractor"] } as const;

export type { Filters, Page, Row, Status, Tone };
export {
  amount,
  Badge,
  Badges,
  CUSTOMERS,
  day,
  everyRow,
  Fact,
  FactGrid,
  Facts,
  instant,
  loadingRecord,
  NONE,
  ONE,
  price,
  quantity,
  RecordBox,
  RecordPicker,
  refusal,
  sayWarnings,
  statusOf,
  SUBCONTRACTORS,
  SUPPLIERS,
  textOfField,
  useDefinition,
  useQuestion,
  useRun,
  useWrite,
  without,
};
