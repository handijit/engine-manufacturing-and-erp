import type { ProgramRecordDialogProps } from "@handijitcom/app-kit/program-react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { SuggestField } from "@handijitcom/app-kit/react";
import { formatPhone } from "@handijitcom/tr";
import type { ReactElement } from "react";

import type { Page, Row } from "./kit";

type Slot = Parameters<
  NonNullable<ProgramRecordDialogProps["renderField"]>[string]
>[0];

/** How many are offered under the field. */
const MOST = 8;
const textOf = (value: unknown): string =>
  typeof value === "string" ? value : "";
/** What tells a firm or a product from its like. */
const WORDS = {
  "party.contact": ({ city, phone }: Row): readonly string[] => [
    formatPhone(textOf(phone)) ?? "",
    textOf(city),
  ],
  "catalog.product": ({ code }: Row): readonly string[] => [textOf(code)],
} as const;

const KnownField = ({
  channel,
  onPick,
  slot: { control, field, label, onChange, value },
}: {
  readonly channel: keyof typeof WORDS;
  readonly slot: Slot;
  readonly onPick: (id: string) => void;
}): ReactElement => {
  const { call } = useEngine();
  return (
    <SuggestField
      {...control}
      label={label}
      type={field.kind === "phone" ? "tel" : "text"}
      value={textOf(value)}
      onChange={(text) => onChange(text)}
      search={async (search) =>
        (
          await call<Page<Row>>(`${channel}:list`, {
            ...(search.trim() === "" ? {} : { search: search.trim() }),
            limit: MOST,
          })
        ).rows.map((row) => ({
          value: row.id,
          label: textOf(row["name"]),
          description: WORDS[channel](row).filter(Boolean).join(" · "),
        }))
      }
      onPick={(option) => onPick(option.value)}
    />
  );
};

/**
 * The fields of a new card that find the ones there are already, as they are typed: the one picked
 * is opened (`onPick`), not written a second time.
 */
const knownBy = (
  channel: keyof typeof WORDS,
  fields: readonly string[],
  onPick: (id: string) => void
): NonNullable<ProgramRecordDialogProps["renderField"]> =>
  Object.fromEntries(
    fields.map((field) => [
      field,
      (slot: Slot) => (
        <KnownField channel={channel} slot={slot} onPick={onPick} />
      ),
    ])
  );

export { knownBy };
