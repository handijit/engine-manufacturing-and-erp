import type { FieldIssue, JsonValue } from "@handijitcom/data";
import { uniqueKey } from "@handijitcom/data";
import type { SqlValue } from "@handijitcom/data/sqlite";
import { EngineError } from "@handijitcom/engine-kit";
import type { RecordService } from "@handijitcom/engine-kit";
import type { SqlConnection } from "@handijitcom/data/sqlite";
import { z } from "zod";

/** The refusals of the engine's own rules (engine document section 5). */
type MfgRefusal =
  | "INVALID"
  | "NOT_FOUND"
  | "CONFLICT"
  | "WRONG_STATUS"
  | "BLOCKED"
  | "DOCUMENT_FINAL";

/** Throws a refusal; `field` is the one to correct, `details` the facts a page reads. */
const refuse = (
  code: MfgRefusal,
  message: string,
  {
    details = {},
    field,
  }: {
    readonly field?: string;
    readonly details?: Readonly<Record<string, JsonValue>>;
  } = {}
): never => {
  const fields: readonly FieldIssue[] =
    field === undefined ? [] : [{ field, message }];
  throw new EngineError(message, code, { fields, details });
};

/** The code a person gives a record, refused in a sentence when another one has it. */
const freeCode = (
  store: {
    readonly list: (query: {
      readonly where: string;
      readonly params: readonly SqlValue[];
    }) => readonly { readonly id: string }[];
  },
  code: string,
  id: string | null = null
): { readonly code: string; readonly code_key: string } => {
  const key = uniqueKey(code);
  const [taken] = store.list({ where: "code_key = ?", params: [key] });
  if (taken !== undefined && taken.id !== id)
    refuse("CONFLICT", `${code} kodu başka bir kayıtta kullanılıyor.`, {
      field: "code",
    });
  return { code, code_key: key };
};

/** Reads of the open file. */
type Reader = {
  readonly all: <R>(sql: string, ...params: SqlValue[]) => R[];
  readonly one: <R>(sql: string, ...params: SqlValue[]) => R | undefined;
};

const createReader = (db: SqlConnection): Reader => ({
  all: <R>(sql: string, ...params: SqlValue[]) =>
    db.prepare(sql).all(...params) as R[],
  one: <R>(sql: string, ...params: SqlValue[]) =>
    db.prepare(sql).get(...params) as R | undefined,
});

/** The inputs operations share. */
const id = z.string().min(1).max(200);
const day = z.iso.date("Geçerli bir tarih yazın.");
const version = z.number().int().min(1);
const quantity = z
  .number()
  .int()
  .positive("Miktar sıfırdan büyük olmalı.")
  .max(1e13);
const price = z.number().int().min(0, "Fiyat eksi olamaz.").max(1e13);
const note = z.string().trim().max(300).default("");
const noInput = z.object({}).optional();

type LabelsAsked = {
  readonly items: readonly { readonly id: string; readonly copies: number }[];
  readonly size: string;
};
/** Which labels to print and on what: each record with its copies. */
const labelsOn = (sizes: readonly string[]): z.ZodType<LabelsAsked, unknown> =>
  z.object({
    items: z
      .array(
        z.object({ id, copies: z.number().int().min(1).max(999).default(1) })
      )
      .min(1)
      .max(500),
    size: z.enum(sizes as [string, ...string[]]).default(sizes[0] as string),
  });
const IN = { id, day, version, quantity, price, note, noInput } as const;

/** A record written whole by a step of its own: its form saves and removes nothing. */
const stepsOnly = (
  view: Pick<RecordService, "find" | "get" | "list">,
  message: string
): RecordService => ({
  ...view,
  save: () => refuse("WRONG_STATUS", message),
  remove: () => refuse("WRONG_STATUS", message),
});

/** A number's key (`uniqueKey`) as the words a search reads: "S-1/A" is found by "s-1" and by "a". */
const wordsOf = (key: string): string =>
  `lower(${["-", "/", ".", "_"].reduce((sql, mark) => `replace(${sql}, '${mark}', ' ')`, key)})`;

/** `?` for each value, for an `IN (…)`. */
const marks = (values: readonly unknown[]): string =>
  values.map(() => "?").join(", ");

export type { Reader, MfgRefusal };
export {
  createReader,
  freeCode,
  IN,
  labelsOn,
  marks,
  refuse,
  stepsOnly,
  wordsOf,
};
