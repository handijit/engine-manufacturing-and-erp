import type { Engine } from "@handijitcom/app-kit/program-react";
import { ScaledInput } from "@handijitcom/ui";
import type { ReactElement } from "react";

import { day, everyRow, NONE, ONE, quantity } from "./kit";
import type { Row } from "./kit";
import { col, FIXED, Lines, NUMERIC, openField } from "./parts";
import { shelfKey } from "./share-out";
import type { Shelf } from "./share-out";

type LotRow = Row & {
  readonly lot_no: string;
  readonly product: string;
  readonly product_name: string;
  readonly quantity: number;
  readonly unit: string;
  readonly expires_on: string | null;
  readonly is_expired: boolean;
};
/** A lot, or goods without one, that a paper may take. */
type Stand = Shelf & {
  readonly product: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly name: string;
  readonly unit: string;
  readonly there: number;
  readonly expiresOn: string | null;
};
/** Goods something is asked of. */
type Asked = {
  readonly of: string;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  /** What there is to use of them. */
  readonly there: number;
  /** The most that is offered of goods without a lot. */
  readonly most: number;
};

const QUANTITY_DIGITS = 4;
const SCALE = Math.log10(ONE);

const standOf = (lot: LotRow, of = lot.product): Stand => ({
  key: shelfKey(of, lot.id),
  of,
  stock: lot.id,
  // Goods past their date are taken by the user's own hand only.
  most: lot.is_expired ? 0 : lot.quantity,
  product: lot.product,
  lot: lot.id,
  lotNo: lot.lot_no,
  name: lot.product_name,
  unit: lot.unit,
  there: lot.quantity,
  expiresOn: lot.expires_on,
});

/** Where the goods asked for stand: their free lots, the nearest date first, or they themselves. */
const standsOf = async (
  call: Engine["call"],
  asked: readonly Asked[]
): Promise<readonly Stand[]> => {
  if (asked.length === 0) return [];
  const rows = await everyRow<LotRow>(call, "stock.lot", {
    filters: {
      product: [...new Set(asked.map(({ product }) => product))],
      state: ["released"],
    },
    sort: { field: "expires_on", direction: "asc" },
  });
  return asked.flatMap(({ most, name, of, product, there, unit }) => {
    const lots = rows.filter((lot) => lot.product === product);
    return lots.length > 0
      ? lots.map((lot) => standOf(lot, of))
      : most <= 0
        ? []
        : [
            {
              key: of,
              of,
              most,
              product,
              lot: null,
              lotNo: null,
              name,
              unit,
              there,
              expiresOn: null,
            },
          ];
  });
};

/** The shelves with how much is taken of each. */
const StandsTable = ({
  empty,
  label,
  onType,
  shares,
  stands,
  title,
}: {
  readonly title: string;
  /** What the quantity is ("Sevk edilecek"). */
  readonly label: string;
  readonly stands: readonly Stand[];
  readonly shares: Readonly<Record<string, number>>;
  readonly onType: (key: string, quantity: number) => void;
  readonly empty: string;
}): ReactElement => (
  <Lines<Stand>
    title={title}
    rows={stands}
    keyOf={({ key }) => key}
    empty={empty}
    columns={[
      col("name", "Ürün", ({ name }) => name, FIXED),
      col("lot", "Lot", ({ lotNo }) => lotNo ?? NONE, FIXED),
      col("date", "Tüketim tarihi", ({ expiresOn }) => day(expiresOn)),
      col(
        "there",
        "Stokta",
        (line) => quantity(line.there, line.unit),
        NUMERIC
      ),
      col(
        "quantity",
        label,
        ({ key, lotNo, name, unit }) => (
          <ScaledInput
            aria-label={`${label} (${unit}): ${lotNo ?? name}`}
            value={shares[key] ?? 0}
            scaleDigits={SCALE}
            maxFractionDigits={QUANTITY_DIGITS}
            onChange={(value) => onType(key, value ?? 0)}
          />
        ),
        openField()
      ),
    ]}
  />
);

export type { LotRow, Stand };
export { standOf, standsOf, StandsTable };
