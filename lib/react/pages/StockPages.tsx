import { useNavigation } from "@handijitcom/app-kit/react";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { ListPage } from "@handijitcom/app-kit/react";
import type { FC } from "react";
import { useState } from "react";

import { giveBack, LabelsDialog } from "../goods";
import { Badge, NONE, quantity } from "../kit";
import type { Row } from "../kit";
import { RecordList } from "../list";
import { SmallList } from "../lists";
import { MovementList } from "../movements";
import { RowButton, useListTabs } from "../parts";
import type { Route } from "../routes";
import { useSteps } from "../steps";
import { CountPanel } from "./CountPanel";

const LIVE_LOTS = { state: ["quarantine", "released", "blocked"] } as const;

/** Stok: what there is, its lots, what came and went, the boxes, the counts and the warehouses. */
const StockPage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const { has } = useEngine();
  const steps = useSteps(() => undefined);
  const [chosen, setChosen] = useState<readonly string[] | null>(null);
  const hasTrace = has("trace");
  const { current, frame, recount } = useListTabs({
    view: "stock",
    title: "Stok",
    tab,
    items: [
      {
        id: "stock",
        label: "Stok",
        record: "catalog.product",
        filters: { active: true },
      },
      { id: "lots", label: "Lotlar", record: "stock.lot", filters: LIVE_LOTS },
      { id: "movements", label: "Hareketler" },
      { id: "receipts", label: "Mal kabuller", record: "stock.receipt" },
      { id: "returns", label: "İadeler", record: "stock.return" },
      ...(hasTrace
        ? [
            {
              id: "packages" as const,
              label: "Koliler",
              record: "trace.package",
              filters: { status: ["open", "closed"] },
            },
            {
              id: "recalls" as const,
              label: "Geri çağırmalar",
              record: "trace.recall",
              filters: { open: true },
            },
          ]
        : []),
      { id: "count", label: "Sayım" },
      { id: "warehouses", label: "Depolar", record: "stock.warehouse" },
    ],
  });
  const receive = {
    label: "Mal kabul",
    isNew: true,
    isWrite: true,
    onClick: () => navigation.navigate({ view: "new-receipt" }),
  };
  switch (current) {
    case "stock":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="product"
          label="Stok"
          filters={filters ?? { active: true }}
          columns={[
            "name",
            {
              key: "on_hand",
              label: "Stokta",
              isNumeric: true,
              render: ({ on_hand: there, unit }: Row) =>
                quantity(there as number, unit),
            },
            {
              key: "critical",
              label: "Kritik seviye",
              isNumeric: true,
              render: ({ critical, unit }: Row) =>
                critical === null ? NONE : quantity(critical as number, unit),
            },
            {
              key: "state",
              label: "Durum",
              isAlwaysVisible: true,
              render: ({ is_critical: isCritical }: Row) =>
                isCritical === true ? (
                  <Badge label="Kritik" tone="danger" />
                ) : (
                  NONE
                ),
            },
            "type",
            "code",
            "purchase_price",
          ]}
          placeholder="Ürün adı, kodu ya da barkodu"
          empty={{
            title: "Stokta ürün yok.",
            description: "Ürünü ekleyin, sonra Mal kabul ile stoğunu girin.",
          }}
          add={receive}
          onOpen={({ id }) =>
            navigation.navigate({ view: "product", id, tab: "stock" })
          }
        />
      );
    case "lots":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="lot"
          label="Lotlar"
          filters={filters ?? LIVE_LOTS}
          columns={[
            "product_name",
            "lot_no",
            {
              key: "quantity",
              label: "Kalan",
              isNumeric: true,
              render: ({ quantity: there, unit }: Row) =>
                quantity(there as number, unit),
            },
            "state",
            "expires_on",
            "came_on",
            "supplier_name",
            "work_order",
            "produced_on",
          ]}
          placeholder="Lot no ya da ürün"
          empty={{
            title: "Lot yok.",
            description:
              "Lot takibi olan ürün mal kabulle ya da mamul girişiyle lot olur.",
          }}
          add={receive}
          onOpen={({ id }) => navigation.navigate({ view: "lot", id })}
          onChosen={{
            label: "Etiket bas",
            run: (rows) => setChosen(rows.map(({ id }) => id)),
          }}
        >
          {() =>
            chosen === null ? null : (
              <LabelsDialog
                kind="lot"
                ids={chosen}
                onClose={() => setChosen(null)}
              />
            )
          }
        </RecordList>
      );
    case "movements":
      return <MovementList frame={frame} />;
    case "receipts":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="receipt"
          label="Mal kabuller"
          filters={filters}
          columns={[
            "contact_name",
            "work",
            "total",
            "status",
            "date",
            "number",
            "order_number",
            "dispatch_no",
            "contact_phone",
          ]}
          placeholder="Mal kabul no, irsaliye no ya da tedarikçi"
          empty={{ title: "Henüz mal kabul yok." }}
          add={receive}
          onOpen={({ id }) => navigation.navigate({ view: "receipt", id })}
        />
      );
    case "returns":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="supplier_return"
          label="Tedarikçiye iadeler"
          filters={filters}
          columns={[
            "contact_name",
            "work",
            "note",
            "status",
            "date",
            "number",
            "dispatch_no",
            "contact_phone",
          ]}
          placeholder="İade no, irsaliye no ya da tedarikçi"
          empty={{ title: "Henüz tedarikçiye iade yok." }}
          add={{
            label: "Tedarikçiye iade et",
            isNew: true,
            isWrite: true,
            onClick: () => giveBack(steps, navigation.navigate),
          }}
          onOpen={({ id }) =>
            navigation.navigate({ view: "supplier-return", id })
          }
        >
          {() => steps.dialog}
        </RecordList>
      );
    case "packages":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="package"
          label="Koliler"
          filters={filters ?? { status: ["open", "closed"] }}
          columns={[
            "contents",
            "contact_name",
            "status",
            "code",
            "kind",
            "shipment_number",
          ]}
          placeholder="Koli no"
          empty={{
            title: "Koli yok.",
            description:
              "Koli açın, lotları okutun, kapatıp etiketini basın; sevkte koliyi okutmak yeter.",
          }}
          add={{
            label: "Yeni koli",
            isWrite: true,
            onClick: () =>
              steps.go({
                channel: "trace.package:save",
                input: { kind: "box" },
                done: "Koli açıldı.",
                then: ({ id }: Row) =>
                  navigation.navigate({ view: "package", id }),
              }),
          }}
          rowAction={({ id, status }) =>
            status === "open" ? null : (
              <RowButton isWrite={false} onClick={() => setChosen([id])}>
                Etiket bas
              </RowButton>
            )
          }
          onOpen={({ id }) => navigation.navigate({ view: "package", id })}
        >
          {() =>
            chosen === null ? null : (
              <LabelsDialog
                kind="package"
                ids={chosen}
                onClose={() => setChosen(null)}
              />
            )
          }
        </RecordList>
      );
    case "recalls":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="recall"
          label="Geri çağırmalar"
          filters={filters}
          columns={[
            "product_name",
            "lot_no",
            "reason",
            {
              key: "is_open",
              label: "Durum",
              isAlwaysVisible: true,
              render: ({ is_open: isOpen }: Row) =>
                isOpen === true ? (
                  <Badge label="Açık" tone="danger" />
                ) : (
                  <Badge label="Kapatıldı" tone="neutral" />
                ),
            },
            "opened_at",
            "closed_at",
            "resolution",
            "code",
          ]}
          placeholder="No, lot ya da ürün"
          empty={{
            title: "Geri çağırma yok.",
            description: "Geri çağırma, lotun sayfasından açılır.",
          }}
          onOpen={({ id }) => navigation.navigate({ view: "recall", id })}
        />
      );
    case "count":
      return <ListPage {...frame} panel={<CountPanel />} />;
    case "warehouses":
      return (
        <SmallList
          frame={frame}
          record="warehouse"
          addLabel="Yeni depo"
          columns={["code", "name", "item_count", "value"]}
          empty="Henüz depo yok."
          onChanged={recount}
        />
      );
  }
};

export { StockPage };
