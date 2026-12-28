import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  PatternState,
  TableCard,
} from "@handijitcom/app-kit/react";
import {
  Button,
  DataTable,
  formatNumber,
  UISize,
  UIVariant,
} from "@handijitcom/ui";
import type { DataTableColumn } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { Badges, instant, NONE, quantity, RecordPicker } from "./kit";
import type { Page } from "./kit";
import type { Frame } from "./list";
import { col, FIXED, Link, LOGGED } from "./parts";
import type { Route } from "./routes";

type Movement = {
  readonly id: string;
  readonly at: string;
  readonly kindLabel: string;
  readonly quantity: number;
  readonly isReversal: boolean;
  readonly note: string;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly warehouse: string;
  readonly reason: string | null;
  readonly paper: string | null;
  readonly document: string | null;
  readonly documentType: string | null;
  readonly order: string | null;
};

/** The page of the paper that moved the goods. */
const PAPERS: Readonly<Record<string, Route["view"]>> = {
  purchase_dispatch: "receipt",
  supplier_return: "supplier-return",
  sales_dispatch: "shipment",
};
const STEP = 100;

const useMovements = (of: {
  readonly product?: string | null;
  readonly lot?: string;
}) => {
  const { call } = useEngine();
  const [pages, setPages] = useState(1);
  const load = useLoad(async () => {
    const read = await Promise.all(
      Array.from({ length: pages }, (_, page) =>
        call<Page<Movement>>("stock.movements", {
          ...of,
          offset: page * STEP,
          limit: STEP,
        })
      )
    );
    return {
      rows: read.flatMap(({ rows }) => rows),
      total: read[0]?.total ?? 0,
    };
  }, [JSON.stringify(of), pages]);
  const { rows = [], total = 0 } = load.data ?? {};
  return {
    load,
    rows,
    total,
    more:
      rows.length < total ? () => setPages((before) => before + 1) : undefined,
  };
};

const columnsOf = (without: ReadonlySet<string>): DataTableColumn<Movement>[] =>
  [
    col<Movement>("at", "Zaman", ({ at }) => instant(at), FIXED),
    col<Movement>("kind", "Hareket", ({ isReversal, kindLabel }) => (
      <Badges
        of={[
          { label: kindLabel, tone: "neutral" },
          isReversal && { label: "Geri alma", tone: "warning" },
        ]}
      />
    )),
    col<Movement>("name", "Ürün", ({ name, product }) => (
      <Link view="product" id={product} text={name} />
    )),
    col<Movement>("lot", "Lot", ({ lot, lotNo }) => (
      <Link view="lot" id={lot} text={lotNo} />
    )),
    col<Movement>("warehouse", "Depo", ({ warehouse }) => warehouse),
    col<Movement>(
      "quantity",
      "Miktar",
      ({ quantity: moved, unit }) =>
        `${moved > 0 ? "+" : ""}${quantity(moved, unit)}`,
      { ...LOGGED, ...FIXED }
    ),
    col<Movement>(
      "paper",
      "Belge",
      ({ document, documentType, order, paper }) =>
        order !== null ? (
          <Link view="work-order" id={order} text={paper} />
        ) : documentType !== null && documentType in PAPERS ? (
          <Link
            view={PAPERS[documentType] as Route["view"]}
            id={document}
            text={paper}
          />
        ) : (
          (paper ?? NONE)
        )
    ),
    col<Movement>(
      "reason",
      "Açıklama",
      ({ note, reason }) => [reason, note].filter(Boolean).join(" · ") || NONE
    ),
  ].filter(({ key }) => !without.has(key));

const More = ({ onClick }: { readonly onClick: () => void }): ReactElement => (
  <Button
    type="button"
    variant={UIVariant.GHOST}
    size={UISize.SMALL}
    onClick={onClick}
  >
    Daha fazla göster
  </Button>
);

/** The movements of a lot or of a product, in a card of its page. */
const Movements = ({
  of,
}: {
  readonly of: { readonly product?: string; readonly lot?: string };
}): ReactElement => {
  const { load, more, rows } = useMovements(of);
  return (
    <TableCard
      title="Hareketler"
      {...(more === undefined ? {} : { footer: <More onClick={more} /> })}
    >
      <PatternState
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
      >
        <DataTable<Movement>
          label="Hareketler"
          rows={rows}
          getRowKey={({ id }) => id}
          emptyMessage="Henüz hareket yok."
          columns={columnsOf(
            new Set(of.lot === undefined ? ["name"] : ["name", "lot"])
          )}
        />
      </PatternState>
    </TableCard>
  );
};

/** Hareketler: everything that came and went, the last first, of all products or of one. */
const MovementList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const [product, setProduct] = useState<string | null>(null);
  const { load, more, rows, total } = useMovements({ product });
  return (
    <ListPage
      {...frame}
      panel={
        <div className="mfg-cards">
          <ContentCard>
            <div className="mfg-scan">
              <RecordPicker
                label="Ürün"
                channel="catalog.product"
                value={product}
                isClearable
                isAddable={false}
                onChange={setProduct}
                hint="Boş bırakılırsa bütün ürünlerin hareketleri görünür."
              />
            </div>
          </ContentCard>
          <TableCard
            title={`${formatNumber(total)} hareket`}
            {...(more === undefined ? {} : { footer: <More onClick={more} /> })}
          >
            <PatternState
              isLoading={load.isLoading && load.data === null}
              error={load.error}
              onRetry={load.reload}
            >
              <DataTable<Movement>
                label="Hareketler"
                rows={rows}
                getRowKey={({ id }) => id}
                emptyMessage="Henüz hareket yok."
                columns={columnsOf(new Set())}
              />
            </PatternState>
          </TableCard>
        </div>
      }
    />
  );
};

export { MovementList, Movements };
