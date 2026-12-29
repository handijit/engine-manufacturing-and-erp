import type { TemplateDefinition } from "@handijitcom/doc-template";
import type { OutputProvider } from "@handijitcom/doc-template/sqlite";
import { OUTPUT_NAMES } from "@handijitcom/engine-manufacturing-and-erp";

/*
 * The parts the engine's papers are written with: doc-template's language over
 * `@handijitcom/document-theme`'s classes. They ship with the program; nobody edits them.
 */

/** A box of a head: its label, the template's words for its value, how many columns it takes. */
type Field = readonly [label: string, value: string, span?: 2 | 3 | 4];
type Cell = {
  readonly label: string;
  /** What stands in it, over the row's own name. */
  readonly value: string;
  readonly isNumber?: boolean;
};

/** The boxes of a head; one whose value is empty is left out, never printed as a dash. */
const fields = (...boxes: readonly Field[]): string =>
  `<div class="hd-boxes">
${boxes
  .map(([label, value, span]) => {
    const box = `<div class="hd-field${span === undefined ? "" : ` hd-field--${String(span)}`}"><span class="hd-field__label">${label}</span><span class="hd-field__value">${value}</span></div>`;
    const [, name] = /^\{\{([\w.]+)[^}]*\}\}$/.exec(value) as RegExpExecArray;
    return `{{#if ${name as string}}}${box}{{/if}}`;
  })
  .join("\n")}
</div>`;

/** Words of their own under a section's bar, in a box as every other value stands. */
const prose = (title: string, words: string): string =>
  `<div class="hd-section">${title}</div>
<div class="hd-boxes"><div class="hd-field hd-field--4"><span class="hd-field__value hd-text">${words}</span></div></div>`;

/**
 * A table of a list's rows under its section's bar. An empty list says so in `empty`'s words;
 * without them the section is left out.
 */
const table = (
  title: string,
  [list, row]: readonly [list: string, row: string],
  cells: readonly Cell[],
  empty?: string
): string => {
  const numeric = ({ isNumber = false }: Cell): string =>
    isNumber ? ' class="num"' : "";
  return `{{#if ${list}}}
<div class="hd-section">${title}</div>
<table class="hd-table">
<thead><tr>${cells.map((cell) => `<th${numeric(cell)}>${cell.label}</th>`).join("")}</tr></thead>
<tbody>
{{#each ${list} as ${row}}}<tr>${cells.map((cell) => `<td${numeric(cell)}>${cell.value}</td>`).join("")}</tr>
{{/each}}</tbody>
</table>
${empty === undefined ? "" : `{{else}}${prose(title, empty)}`}{{/if}}`;
};

const signs = (...titles: readonly string[]): string =>
  `<div class="hd-signs">${titles
    .map((title) => `<div><span class="hd-sign__title">${title}</span></div>`)
    .join("")}</div>`;

const quantity = (value: string, unit: string): string =>
  `{{${value} | quantity:4:${unit}}}`;

/** A paper of the engine: the letterhead, its parts, the footer. */
const paper = (
  output: string,
  parts: readonly string[],
  {
    css,
    size = "A4",
  }: { readonly css?: string; readonly size?: TemplateDefinition["paper"] } = {}
): TemplateDefinition => ({
  key: `mfg.${output}`,
  name: OUTPUT_NAMES[output] as string,
  kind: "letter",
  paper: size,
  ...(css === undefined ? {} : { css }),
  source: ["{{> letterhead}}", ...parts, "{{> footer}}"].join("\n"),
});

/** The head of a paper's data: its name and the number that tells it from others. */
const headOf = (
  output: string,
  number: string
): { readonly title: string; readonly subtitle: string } => ({
  title: OUTPUT_NAMES[output] as string,
  subtitle: number,
});

/** Whose paper it is, read in the data it is printed with: a kept paper's file keeps its name too. */
type NamedAfter = readonly [group: string, field: string];

/** The words of a printed value; null where the paper has none. */
const printedText = (
  printed: Readonly<Record<string, unknown>>,
  [group, field]: NamedAfter
): string | null =>
  (printed[group] as Readonly<Record<string, string | null>>)[field] as
    string | null;

type PaperOf = {
  readonly template: TemplateDefinition;
  /** The product, the firm or the machine its file is named after; absent: the document alone. */
  readonly of?: NamedAfter;
  /** The number of the record, for the paper's head and its file. */
  readonly number: (record: string) => string;
  readonly data: (
    record: string,
    params: Readonly<Record<string, unknown>>
  ) => Readonly<Record<string, unknown>>;
} & Pick<OutputProvider, "frozen" | "live">;

/** An output printed on one of the engine's own papers. */
const paperOutput = (
  code: string,
  { data, frozen, live, number, of, template }: PaperOf
): OutputProvider => ({
  code,
  layouts: { [template.paper as string]: template },
  title: (record) =>
    [OUTPUT_NAMES[code], number(record)].filter(Boolean).join(" "),
  fileName: (record, _params, printed) => ({
    of: of === undefined ? null : printedText(printed, of),
    document: OUTPUT_NAMES[code] as string,
    detail: number(record),
  }),
  data: (record, company, params) => ({
    company,
    document: headOf(code, number(record)),
    ...data(record, params),
  }),
  ...(frozen === undefined ? {} : { frozen }),
  ...(live === undefined ? {} : { live }),
});

export type { Cell, Field };
export {
  fields,
  headOf,
  paper,
  paperOutput,
  printedText,
  prose,
  quantity,
  signs,
  table,
};
