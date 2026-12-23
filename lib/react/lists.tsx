import {
  RecordListSettings,
  useEngine,
} from "@handijitcom/app-kit/program-react";
import type { AnyRecordDefinition } from "@handijitcom/app-kit/records";
import { ListPage } from "@handijitcom/app-kit/react";
import type { ReactElement } from "react";

import { textOfField, useDefinition } from "./kit";
import type { Row } from "./kit";
import type { Frame } from "./list";

/** A small list of a page's tab: its rows are changed in a dialog and none has a page. */
const SmallList = ({
  addLabel,
  columns,
  empty,
  frame,
  onChanged,
  record,
}: {
  readonly frame: Frame;
  readonly record: string;
  readonly addLabel: string;
  readonly columns: readonly string[];
  readonly empty: string;
  readonly onChanged: () => void;
}): ReactElement => {
  const definition = useDefinition(record);
  const { term } = useEngine();
  const fields = definition.fields as AnyRecordDefinition["fields"];
  return (
    <ListPage
      {...frame}
      panel={
        <RecordListSettings<Row>
          record={record}
          label={term((definition.terms as { many: string }).many)}
          addLabel={addLabel}
          emptyMessage={empty}
          onChanged={onChanged}
          columns={columns.map((key) => {
            const field = fields[key] as (typeof fields)[string];
            const isNumber =
              field.kind === "number" || field.kind === "integer";
            return {
              key,
              label: field.label as string,
              isAlwaysVisible: key === definition.title,
              ...(isNumber ? { isNumeric: true } : {}),
              render: (row) => textOfField(field, row[key], row),
            };
          })}
        />
      }
    />
  );
};

export { SmallList };
