import { discountText, parseDiscount } from "@handijitcom/app-kit";
import type { Discount } from "@handijitcom/app-kit";
import { discountCell, DiscountField } from "@handijitcom/app-kit/react";
import { sayError } from "@handijitcom/app-kit/program-react";
import { Field } from "@handijitcom/ui";
import type { DataTableCellEdit } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useRef, useState } from "react";

import { useWrite } from "./kit";
import type { Row } from "./kit";

/** An order's discount as its row says it: a rate stays a rate, an amount the amount. */
const discountOf = (row: Row): Discount | null => {
  const rate = row["discount_rate"] as number | null;
  const amount = row["discount"] as number | null;
  if (rate !== null) return { rate } as Discount;
  return amount === null ? null : ({ amount } as Discount);
};

/** Writes the discount of a whole order; the sentence of a refusal, null when it is written. */
const useDiscount = (
  channel: string,
  onChanged: () => void
): ((order: string, discount: Discount | null) => Promise<string | null>) => {
  const write = useWrite();
  return async (order, discount) => {
    try {
      await write(
        `${channel}.discount`,
        { order, discount },
        {
          done: discount === null ? "İskonto kalktı." : "İskonto kaydedildi.",
          onUndone: onChanged,
        }
      );
      onChanged();
      return null;
    } catch (error) {
      return sayError(error);
    }
  };
};

/** An order that ended keeps its discount; a draft and an approved one are still bargained over. */
const canDiscount = ({ status }: Row): boolean =>
  status !== "cancelled" && status !== "closed";

/** The cell of a list the discount of an order is typed in. */
const useDiscountCell = (
  channel: string,
  onChanged: () => void
): DataTableCellEdit<Row> => {
  const save = useDiscount(channel, onChanged);
  return discountCell<Row>({
    value: discountOf,
    canEdit: canDiscount,
    onSave: ({ id }, discount) => save(id, discount),
  });
};

/** "İskonto" of an order, on its own page: written when the field is left or Enter is pressed. */
const OrderDiscount = ({
  channel,
  onSaved,
  order,
  value,
}: {
  readonly channel: string;
  readonly order: string;
  readonly value: Discount | null;
  readonly onSaved: () => void;
}): ReactElement => {
  const save = useDiscount(channel, onSaved);
  const [typed, setTyped] = useState<Discount | null>(value);
  const [problem, setProblem] = useState<string | null>(null);
  /** What was sent last: leaving the field after Enter does not write it again. */
  const sent = useRef(discountText(value));
  const settle = async (text: string): Promise<void> => {
    const read = parseDiscount(text);
    // The field says itself why it cannot be read; nothing is written.
    if ("error" in read || discountText(read.value) === sent.current) return;
    sent.current = discountText(read.value);
    const refusal = await save(order, read.value);
    setProblem(refusal);
    if (refusal !== null) sent.current = discountText(value);
  };
  return (
    <Field
      label="İskonto"
      hint="Siparişin tamamına: 250 ya da %10"
      {...(problem === null ? {} : { error: problem })}
    >
      {(control) => (
        <div
          onBlur={({ target }) =>
            void settle((target as unknown as HTMLInputElement).value)
          }
          onKeyDown={({ key, target }) => {
            if (key === "Enter")
              void settle((target as HTMLInputElement).value);
          }}
        >
          <DiscountField
            {...control}
            value={typed}
            onChange={(next) => {
              setProblem(null);
              setTyped(next);
            }}
            testId="order-discount"
          />
        </div>
      )}
    </Field>
  );
};

export { canDiscount, OrderDiscount, useDiscountCell };
