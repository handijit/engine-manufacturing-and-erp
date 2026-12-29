import type { Kurus, Pct2 } from "@handijitcom/decimal";
import type { CalculationInput } from "@handijitcom/domain-commercial-document";
import { VatSection } from "@handijitcom/domain-commercial-document/react";
import {
  useCompanyVatRate,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { ContentCard, PatternState } from "@handijitcom/app-kit/react";
import { formatMoney, formatPercent } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { OrderDiscount } from "./discount";
import { Fact, FactGrid, useRun } from "./kit";

type Totals = {
  readonly draft: CalculationInput;
  /** The VAT rate of each card on it, by its variant. */
  readonly cardRates: Readonly<Record<string, Pct2>>;
  readonly subtotal: number;
  /** What the discount of the whole order comes to, and its rate when it is one. */
  readonly discount: number;
  readonly discountRate: number | null;
  readonly vat: number;
  readonly withholding: number;
  readonly payable: number;
};

/** An order's end: its VAT, worked out from the cards and the company, and what it comes to. */
const OrderVat = ({
  channel,
  hasDiscount,
  isDraft,
  isSupplier = false,
  onSaved,
  order,
  version,
}: {
  readonly channel: "orders.order" | "purchasing.order";
  readonly order: string;
  /** The VAT of an approved order does not change. */
  readonly isDraft: boolean;
  /** Its discount may still change. */
  readonly hasDiscount: boolean;
  readonly isSupplier?: boolean;
  /** The order as the page has it: another version of it is read again. */
  readonly version: number;
  readonly onSaved: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const run = useRun();
  const company = useCompanyVatRate();
  const load = useLoad(
    () => call<Totals>(`${channel}.totals`, { order }),
    [channel, order, version]
  );
  const { data } = load;
  /** What was just chosen stays on the page while it is written. */
  const [chosen, setChosen] = useState<{
    readonly of: Totals;
    readonly draft: CalculationInput;
  } | null>(null);
  const save = async (of: Totals, draft: CalculationInput): Promise<void> => {
    setChosen({ of, draft });
    const saved = await run(
      `${channel}.vat`,
      {
        order,
        lines: draft.lines.map((line) => ({
          line: line.id,
          vatRate: line.vatRate ?? 0,
          exemptionCode: line.exemptionCode ?? null,
          withholding: line.withholding ?? null,
        })),
        vatCorrections: draft.vatCorrections ?? [],
      },
      { done: "KDV değişti.", onUndone: onSaved }
    );
    if (saved === undefined) setChosen(null);
    else onSaved();
  };
  return (
    <ContentCard title="Toplam">
      <PatternState
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
      >
        {data === null ? null : (
          <>
            <VatSection
              value={chosen?.of === data ? chosen.draft : data.draft}
              onChange={(next) => void save(data, next)}
              {...(company === null ? {} : { defaultVatRate: company as Pct2 })}
              isInTotals
              rateOf={({ item }) => data.cardRates[item?.id ?? ""] ?? null}
              isSupplier={isSupplier}
              hasReasons={isDraft}
              isReadOnly={!isDraft}
            />
            {hasDiscount ? (
              <OrderDiscount
                // Another version of the order may have another discount.
                key={`${String(version)}-${String(data.discount)}`}
                channel={channel}
                order={order}
                value={
                  data.discountRate !== null
                    ? { rate: data.discountRate as Pct2 }
                    : data.discount === 0
                      ? null
                      : { amount: data.discount as Kurus }
                }
                onSaved={() => {
                  // An approved order keeps its version.
                  load.reload();
                  onSaved();
                }}
              />
            ) : null}
            <FactGrid>
              <Fact
                label="Ara toplam"
                value={formatMoney(data.subtotal + data.discount)}
              />
              {data.discount === 0 ? null : (
                <Fact
                  label={
                    data.discountRate === null
                      ? "İskonto"
                      : `İskonto (${formatPercent(data.discountRate / 100)})`
                  }
                  value={formatMoney(-data.discount)}
                />
              )}
              <Fact label="KDV" value={formatMoney(data.vat)} />
              {data.withholding === 0 ? null : (
                <Fact
                  label="KDV tevkifatı"
                  value={formatMoney(-data.withholding)}
                />
              )}
              <Fact label="Toplam" value={formatMoney(data.payable)} />
            </FactGrid>
          </>
        )}
      </PatternState>
    </ContentCard>
  );
};

export { OrderVat };
