import type { ReactElement } from "react";

import { NONE, price, quantity } from "./kit";
import type { Row } from "./kit";
import { col, FIXED, Link } from "./parts";
import { RowsTable } from "./rows-table";
import type { Line, OpenLines } from "./rows-table";

/** What an order's page knows of the products on it. */
type Goods = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
};

/** The lines of a draft order, typed in the table; an approved one shows how far it went instead. */
const DraftLines = ({
  goods,
  onChanged,
  open,
  record,
  row,
}: {
  readonly record: "customer_order" | "purchase_order";
  readonly row: Row;
  readonly goods: readonly Goods[];
  readonly onChanged: () => void;
  readonly open: OpenLines;
}): ReactElement => {
  const known = new Map(goods.map((each) => [each.product, each]));
  const cardOf = (line: Line): Goods | undefined =>
    known.get(line["product"] as string);
  return (
    <RowsTable
      open={open}
      record={record}
      row={row}
      field="lines"
      title="Satırlar"
      empty="Satır yok. Ürün ekle ile başlayın."
      add="Ürün ekle"
      blank={{ product: null, quantity: null, unit_price: null }}
      missing={(line) =>
        line["product"] === null
          ? "Ürünü seçin."
          : line["quantity"] === null
            ? "Miktarı yazın."
            : null
      }
      nameOf={(_key, id) => known.get(id)?.name}
      onChanged={onChanged}
      columns={[
        col(
          "product",
          "Ürün",
          (line) => (
            <Link
              view="product"
              id={line["product"]}
              text={cardOf(line)?.name ?? line["product__display"]}
            />
          ),
          FIXED
        ),
        col(
          "quantity",
          "Miktar",
          (line) =>
            line["quantity"] === null
              ? NONE
              : quantity(line["quantity"] as number, cardOf(line)?.unit ?? ""),
          { isNumeric: true, ...FIXED }
        ),
        col(
          "unit_price",
          "Birim fiyat (KDV hariç)",
          (line) => price(line["unit_price"] as number | null),
          { isNumeric: true, isMoney: true }
        ),
      ]}
    />
  );
};

export { DraftLines };
