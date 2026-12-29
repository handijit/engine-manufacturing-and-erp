import { ProgramRefusalError } from "@handijitcom/app-kit";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import { WriteFormDialog } from "@handijitcom/app-kit/react";
import {
  fieldProblem,
  RecordField,
  spanOf,
  useRecordTexts,
} from "@handijitcom/app-kit/records";
import type {
  AnyRecordDefinition,
  FieldRenderer,
  RefOptions,
} from "@handijitcom/app-kit/records";
import { isFieldVisible } from "@handijitcom/engine-kit";
import { Disclosure, FormGrid, FormGridItem } from "@handijitcom/ui";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useState } from "react";

import { RecordBox, useQuestion, without } from "./kit";
import type { Filters, Page } from "./kit";

type FieldDef = AnyRecordDefinition["fields"][string];
/** A field as a record defines it, with what narrows the records a reference offers. */
type ActionField = FieldDef & {
  readonly filters?: Filters;
  readonly span?: 4 | 6 | 12;
};
type ActionValues = Readonly<Record<string, unknown>>;
type Problems = Readonly<Record<string, string>>;

const own = (text: unknown): string => String(text);
const isBlank = (value: unknown): boolean =>
  value === null || value === undefined || value === "";
type FormSpec = {
  readonly fields: Readonly<Record<string, ActionField>>;
  readonly initial?: ActionValues | undefined;
  /** What is wrong beyond a missing or malformed value, by field. */
  readonly check?: ((values: ActionValues) => Problems) | undefined;
  readonly renderField?: Readonly<Record<string, FieldRenderer>> | undefined;
};
type ActionFormProps = FormSpec & {
  readonly title: string;
  readonly description?: ReactNode;
  readonly submitLabel: string;
  /** Fields that come filled or are seldom asked: under a closed "Diğer bilgiler". */
  readonly more?: readonly string[];
  /** Writes; a refusal is said under its field, or at the foot when it has none here. */
  readonly onSubmit: (values: ActionValues) => Promise<unknown>;
  readonly onClose: () => void;
  /** What is asked before the write, once the fields are right; null: nothing. */
  readonly confirm?: ((values: ActionValues) => string | null) | undefined;
  /** Drawn over the fields: what the form is about. */
  readonly children?: ReactNode;
  readonly size?: ComponentProps<typeof WriteFormDialog>["size"];
  readonly isWrite?: boolean;
  readonly isDirty?: boolean;
  readonly testId?: string;
};

/** Finds records by typing, for the references inside a table of rows. */
const useRefOptions = (): RefOptions => {
  const { call, recordOf } = useEngine();
  return async (record, search) => {
    const { channel, title } = recordOf(record) as AnyRecordDefinition;
    const { rows } = await call<Page<Record<string, unknown>>>(
      `${channel}:list`,
      { ...(search === "" ? {} : { search }), limit: 20 }
    );
    return rows.map((row) => ({
      value: row["id"] as string,
      label: own(row[title]),
    }));
  };
};

/** The names of the records a table of rows starts with. */
const useRowNames = (
  fields: ActionFormProps["fields"],
  initial: ActionValues
): Load<Readonly<Record<string, string>>> => {
  const { call, recordOf } = useEngine();
  const asked = Object.entries(fields).flatMap(([key, field]) =>
    field.kind === "rows"
      ? Object.entries(field.columns).flatMap(([column, def]) =>
          def.kind === "ref"
            ? ((initial[key] ?? []) as readonly ActionValues[]).flatMap(
                (row) =>
                  isBlank(row[column])
                    ? []
                    : [[def.record, row[column] as string] as const]
              )
            : []
        )
      : []
  );
  return useLoad(
    async () =>
      Object.fromEntries(
        await Promise.all(
          asked.map(async ([record, id]) => {
            const { channel, title } = recordOf(record) as AnyRecordDefinition;
            const row = await call<ActionValues>(`${channel}:get`, id);
            return [id, own(row[title])] as const;
          })
        )
      ),
    [JSON.stringify(asked)]
  );
};

type Fields = {
  /** What the form shows is read from: nothing is written before the names of its rows. */
  readonly reads: readonly Load<unknown>[];
  readonly values: ActionValues;
  readonly set: (values: ActionValues) => void;
  /** Checks the fields named (all when none is): whether they are as they should be. */
  readonly isValid: (keys?: readonly string[]) => boolean;
  /** The values of the fields that are asked. */
  readonly read: () => ActionValues;
  /** Puts a refusal under the field it names; the sentence when it names none of these. */
  readonly refuse: (failure: unknown) => string | null;
  /** Whether one of the fields named has a problem to show. */
  readonly hasProblem: (keys: readonly string[]) => boolean;
  /** The fields named, as a record's form draws them. */
  readonly draw: (options?: {
    readonly keys?: readonly string[];
    readonly isNarrow?: boolean;
  }) => ReactNode;
};

/** A form's values, checked as each field's kind asks and drawn as a record's are. */
const useFields = ({
  check = () => ({}),
  fields,
  initial = {},
  renderField = {},
}: FormSpec): Fields => {
  const { validation } = useRecordTexts();
  const { recordOf } = useEngine();
  const options = useRefOptions();
  const names = useRowNames(fields, initial);
  const [values, setValues] = useState<ActionValues>(initial);
  const [problems, setProblems] = useState<Problems>({});
  const shown = Object.entries(fields).filter(([, field]) =>
    isFieldVisible(field, values)
  );
  const only = (keys: readonly string[] | undefined) =>
    shown.filter(([key]) => keys?.includes(key) !== false);
  return {
    reads: [names],
    values,
    set: (changed) => setValues((before) => ({ ...before, ...changed })),
    isValid: (keys) => {
      const found: Record<string, string> = {};
      for (const [key, field] of only(keys)) {
        const problem = fieldProblem(
          field,
          own(field.label),
          values[key] ?? null,
          validation,
          own
        );
        if (problem !== null) found[key] = problem;
      }
      if (Object.keys(found).length === 0) Object.assign(found, check(values));
      setProblems(found);
      return Object.keys(found).length === 0;
    },
    read: () =>
      Object.fromEntries(shown.map(([key]) => [key, values[key] ?? null])),
    refuse: (failure) => {
      const refused =
        failure instanceof ProgramRefusalError ? failure.fields : [];
      // A refusal of a cell names its row too ("lines.2.expiresOn").
      const placed = refused.flatMap(({ field, message }) => {
        const [key = ""] = field.split(".");
        return shown.some(([name]) => name === key) ? [[key, message]] : [];
      });
      setProblems(Object.fromEntries(placed) as Problems);
      return placed.length === 0 ? sayError(failure) : null;
    },
    hasProblem: (keys) => keys.some((key) => problems[key] !== undefined),
    draw: ({ isNarrow = false, keys } = {}) =>
      only(keys).map(([key, field]) => {
        const label = own(field.label);
        const problem = problems[key];
        const pick: FieldRenderer | undefined =
          field.kind === "ref"
            ? ({ control, onChange, value }) => (
                <RecordBox
                  control={control}
                  label={label}
                  channel={
                    (recordOf(field.record) as AnyRecordDefinition)
                      .channel as string
                  }
                  filters={field.filters}
                  value={(value ?? null) as string | null}
                  isClearable={field.required !== true}
                  onChange={onChange}
                  testId={`field-${key}`}
                />
              )
            : undefined;
        const render = renderField[key] ?? pick;
        return (
          <FormGridItem
            key={key}
            span={field.span ?? (isNarrow ? 12 : spanOf(field))}
          >
            <RecordField
              name={key}
              field={field}
              label={label}
              value={values[key] ?? null}
              onChange={(value) => {
                setValues((before) => ({ ...before, [key]: value }));
                setProblems((before) => without(before, key));
              }}
              resolve={own}
              options={options}
              displays={names.data ?? {}}
              {...(problem === undefined ? {} : { error: problem })}
              {...(render === undefined ? {} : { render })}
            />
          </FormGridItem>
        );
      }),
  };
};

/** A step's form in a dialog. */
const ActionForm = ({
  check,
  children,
  confirm,
  description,
  fields,
  initial,
  isDirty,
  isWrite = true,
  more = [],
  onClose,
  onSubmit,
  renderField,
  size,
  submitLabel,
  testId,
  title,
}: ActionFormProps): ReactElement => {
  const form = useFields({ check, fields, initial, renderField });
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const [isMoreOpen, setMoreOpen] = useState(false);
  const { form: words } = useRecordTexts();
  const { ask, question } = useQuestion();
  const submit = async (): Promise<void> => {
    setError(null);
    if (!form.isValid()) return;
    const doubt = confirm?.(form.read()) ?? null;
    if (doubt !== null && !(await ask(doubt, submitLabel))) return;
    setSaving(true);
    try {
      await onSubmit(form.read());
    } catch (failure) {
      setError(form.refuse(failure));
    } finally {
      setSaving(false);
    }
  };
  const asked = Object.values(fields);
  const width = asked.some(({ kind }) => kind === "rows")
    ? "document"
    : asked.length > 4
      ? "standard"
      : "compact";
  return (
    <>
      <WriteFormDialog
        isOpen
        title={title}
        submitLabel={submitLabel}
        isSubmitting={isSaving}
        isWrite={isWrite}
        error={error}
        onClose={onClose}
        onSubmit={submit}
        reads={form.reads}
        size={size ?? width}
        {...(isDirty === undefined ? {} : { isDirty })}
        {...(description === undefined ? {} : { description })}
        {...(testId === undefined ? {} : { testId })}
      >
        {/* A code read into a choice of the form is the form's, never the scan box's behind it. */}
        <div data-takes-codes="">
          <FormGrid>
            {children === undefined ? null : (
              <FormGridItem span={12}>{children}</FormGridItem>
            )}
            {form.draw({
              isNarrow: width === "compact",
              keys: Object.keys(fields).filter((key) => !more.includes(key)),
            })}
            {more.length === 0 ? null : (
              <FormGridItem span={12}>
                <Disclosure
                  variant="plain"
                  summary={words.more}
                  isOpen={isMoreOpen || form.hasProblem(more)}
                  onOpenChange={setMoreOpen}
                >
                  <FormGrid>
                    {form.draw({ isNarrow: width === "compact", keys: more })}
                  </FormGrid>
                </Disclosure>
              </FormGridItem>
            )}
          </FormGrid>
        </div>
      </WriteFormDialog>
      {question}
    </>
  );
};

export type { ActionField, ActionValues, Fields };
export { ActionForm, useFields, useRefOptions };
