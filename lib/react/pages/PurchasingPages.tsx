import { today } from "@handijitcom/date";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  RecordPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  OUTPUT,
  PURCHASE_ORDER_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { formatPercent, TableCheckbox } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import {
  amount,
  day,
  Facts,
  loadingRecord,
  NONE,
  price,
  quantity,
  statusOf,
  SUPPLIERS,
} from "../kit";
import type { Row } from "../kit";
import { RecordList } from "../list";
import type { Frame } from "../list";
import { DraftLines } from "../order-lines";
import { canDiscount } from "../discount";
import { OrderVat } from "../order-vat";
import {
  act,
  col,
  FIXED,
  Lines,
  LineTable,
  Link,
  MONEY,
  NUMERIC,
  Related,
  useListTabs,
  useTab,
} from "../parts";
import { supplierOnly } from "../refs";
import { useOpenLines } from "../rows-table";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";
import { ContactList } from "./ContactPages";

type Need = {
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly forOrders: number;
  readonly critical: number;
  readonly inStock: number;
  readonly inQuarantine: number;
  readonly onTheWay: number;
  readonly unitPrice: number | null;
  readonly supplier: string | null;
  readonly supplierName: string | null;
  readonly toOrder: number;
};

/** İhtiyaçlar: what the open orders and the critical levels ask for; the ticked ones are ordered. */
const NeedList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const [search, setSearch] = useTabState("search", "");
  const [keys, setKeys] = useState<ReadonlySet<string>>(new Set());
  const load = useLoad(() => call<readonly Need[]>("purchasing.needs"), []);
  const steps = useSteps(() => {
    setKeys(new Set());
    load.reload();
  });
  const wanted = search.trim().toLocaleLowerCase("tr-TR");
  const rows = (load.data ?? []).filter(({ code, name, supplierName }) =>
    `${code} ${name} ${supplierName ?? ""}`
      .toLocaleLowerCase("tr-TR")
      .includes(wanted)
  );
  const chosen = rows.filter(({ product }) => keys.has(product));
  const order = (needs: readonly Need[]): void =>
    steps.form({
      channel: "purchasing.createOrders",
      title: "Sipariş oluştur",
      description: "Her tedarikçiye bir sipariş taslağı açılır.",
      submitLabel: "Sipariş oluştur",
      done: "Sipariş taslağı açıldı.",
      canUndo: true,
      fields: {
        lines: {
          kind: "rows",
          label: "Sipariş edilecek",
          required: true,
          maxRows: 500,
          columns: {
            product: {
              kind: "ref",
              label: "Ürün",
              record: "product",
              display: "name",
              table: "product_product",
              required: true,
            },
            quantity: {
              kind: "number",
              label: "Miktar",
              scale: "qty4",
              required: true,
              min: 1,
            },
            supplier: {
              kind: "ref",
              label: "Tedarikçi",
              record: "contact",
              display: "name",
              table: "party_contact",
              required: true,
            },
          },
        },
        dueOn: { kind: "date", label: "Beklenen tarih" },
      },
      initial: {
        lines: needs.map(({ product, supplier, toOrder }) => ({
          product,
          quantity: toOrder,
          supplier,
        })),
      },
      then: (orders: readonly Row[]) => {
        const [first] = orders;
        if (orders.length === 1 && first !== undefined)
          navigation.navigate({ view: "purchase-order", id: first.id });
        else navigation.navigate({ view: "purchasing", tab: "orders" });
      },
    });
  const tick = (product: string): void => {
    const next = new Set(keys);
    if (!next.delete(product)) next.add(product);
    setKeys(next);
  };
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: "Sipariş oluştur",
          isNew: true,
          isWrite: true,
          onClick: () => order(chosen.length > 0 ? chosen : rows),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Ürün ya da tedarikçi",
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Eksik malzeme yok.",
          description:
            "Açık üretim emirlerinin eksiği ve kritik seviyenin altına inen ürünler burada görünür.",
        }}
        footer={{
          count:
            chosen.length === 0
              ? `${String(rows.length)} ürün eksik`
              : `${String(chosen.length)} ürün seçildi`,
          hint: "Seçmezseniz listenin tamamı sipariş edilir.",
        }}
      >
        <LineTable<Need>
          title="İhtiyaçlar"
          rows={rows}
          keyOf={({ product }) => product}
          empty="Eksik malzeme yok."
          onOpen={({ product }) =>
            navigation.navigate({ view: "product", id: product })
          }
          columns={[
            col(
              "select",
              "Seç",
              ({ name, product }) => (
                <TableCheckbox
                  label={`Seç: ${name}`}
                  checked={keys.has(product)}
                  onChange={() => tick(product)}
                  onClick={(event) => event.stopPropagation()}
                />
              ),
              FIXED
            ),
            col(
              "name",
              "Ürün",
              ({ name, product }) => (
                <Link view="product" id={product} text={name} />
              ),
              FIXED
            ),
            col(
              "orders",
              "Emirler için",
              ({ forOrders, unit }) => quantity(forOrders, unit),
              NUMERIC
            ),
            col(
              "critical",
              "Kritik seviye",
              ({ critical, unit }) => quantity(critical, unit),
              NUMERIC
            ),
            col(
              "stock",
              "Stokta",
              ({ inStock, unit }) => quantity(inStock, unit),
              NUMERIC
            ),
            col(
              "waiting",
              "Karantinada",
              ({ inQuarantine, unit }) => quantity(inQuarantine, unit),
              NUMERIC
            ),
            col(
              "coming",
              "Yolda",
              ({ onTheWay, unit }) => quantity(onTheWay, unit),
              NUMERIC
            ),
            col(
              "toOrder",
              "Sipariş edilecek",
              ({ toOrder, unit }) => quantity(toOrder, unit),
              { ...NUMERIC, ...FIXED }
            ),
            col(
              "supplier",
              "Son tedarikçi",
              ({ supplierName }) => supplierName ?? NONE
            ),
          ]}
        />
      </ListPage>
      {steps.dialog}
    </>
  );
};

/** Satın alma: what is short, the orders given for it and who they are given to. */
const PurchasingPage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const steps = useSteps(() => undefined);
  const { current, frame } = useListTabs({
    view: "purchasing",
    title: "Satın alma",
    tab,
    items: [
      { id: "needs", label: "İhtiyaçlar", rows: "purchasing.needs" },
      {
        id: "orders",
        label: "Siparişler",
        record: "purchasing.order",
      },
      {
        id: "suppliers",
        label: "Tedarikçiler",
        record: "party.contact",
        filters: SUPPLIERS,
      },
    ],
  });
  if (current === "needs") return <NeedList frame={frame} />;
  if (current === "suppliers")
    return <ContactList frame={frame} side="supplier" />;
  return (
    <RecordList
      key={current}
      frame={frame}
      record="purchase_order"
      label="Alış siparişleri"
      filters={filters}
      columns={[
        "contact_name",
        "work",
        "total",
        "discount",
        "received_rate",
        "status",
        "due_on",
        "number",
        "date",
        "contact_phone",
      ]}
      placeholder="Sipariş no ya da tedarikçi"
      empty={{
        title: "Alış siparişi yok.",
        description: "İhtiyaçlar sekmesinden ya da buradan sipariş açın.",
      }}
      add={{
        label: "Yeni alış siparişi",
        isWrite: true,
        onClick: () =>
          steps.record({
            record: "purchase_order",
            title: "Yeni alış siparişi",
            size: "document",
            initial: { date: today() },
            renderField: supplierOnly,
            onSaved: ({ id }) =>
              navigation.navigate({ view: "purchase-order", id }),
          }),
      }}
      onOpen={({ id }) => navigation.navigate({ view: "purchase-order", id })}
    >
      {() => steps.dialog}
    </RecordList>
  );
};

type Line = {
  readonly line: string;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly ordered: number;
  readonly received: number;
  readonly receivedRate: number;
  readonly left: number;
  readonly unitPrice: number;
  readonly amount: number;
};

/** Alış siparişi: what was asked of a supplier and how much of it came. */
const PurchaseOrderPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const { call, print } = useEngine();
  const open = useOpenLines();
  const tabs = useTab(tab, open.keep);
  const load = useRecord("purchase_order", id, () =>
    call<readonly Line[]>("purchasing.order.detail", { order: id })
  );
  const steps = useSteps(load.reload);
  const list: Route = { view: "purchasing", tab: "orders" };
  const back = {
    label: "Alış siparişleri",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return (
      <RecordPage {...loadingRecord({ title: "Alış siparişi", back, load })} />
    );
  const { detail: lines, row } = load.data;
  const status = row["status"] as string;
  const isDraft = status === "draft";
  const isLive = ["waiting", "partly"].includes(status);
  const number = (row["number"] ?? "Alış siparişi taslağı") as string;
  const order = { order: id };
  const receive = (): void =>
    navigation.navigate({ view: "new-receipt", order: id });
  const confirm = async (): Promise<void> => {
    // The line typed last goes with the order.
    if (!(await open.keep())) return;
    await steps.go({
      channel: "purchasing.order.confirm",
      input: order,
      done: "Sipariş verildi olarak yazıldı.",
    });
  };
  return (
    <>
      <RecordPage
        testId="purchase-order"
        title={`${number} · ${row["contact_name"] as string}`}
        reference={number}
        status={statusOf(
          "purchase_order",
          PURCHASE_ORDER_STATUS_OPTIONS,
          status
        )}
        meta={[
          ...(row["total"] === null
            ? []
            : [`${price((row["total"] as number) * 100)} + KDV`]),
          row["due_on"] === null
            ? day(row["date"])
            : `${day(row["due_on"])} bekleniyor${row["is_late"] === true ? ", gecikti" : ""}`,
        ].join(" · ")}
        back={back}
        {...(isDraft || isLive
          ? {
              nextStep: { label: "Mal kabul", isWrite: true, onClick: receive },
            }
          : {})}
        secondaryActions={
          isDraft
            ? [
                act("edit", "Düzenle", () =>
                  steps.record({
                    record: "purchase_order",
                    title: "Alış siparişini düzenle",
                    size: "document",
                    row,
                    renderField: supplierOnly,
                  })
                ),
                act("confirm", "Siparişi ver", confirm),
              ]
            : []
        }
        actions={[
          act(
            "print",
            "Sipariş formunu yazdır",
            () => print({ output: OUTPUT.purchaseOrder, record: id }),
            { isWrite: false }
          ),
          ...(isDraft
            ? [
                act(
                  "remove",
                  "Sil",
                  () =>
                    steps.go({
                      channel: "purchasing.order:remove",
                      input: { id, version: row.version },
                      done: "Sipariş taslağı silindi.",
                      undoneTo: { view: "purchase-order", id },
                      then: () => navigation.replace(list),
                    }),
                  { isDanger: true }
                ),
              ]
            : []),
          ...(isLive
            ? [
                act("due", "Beklenen tarihi değiştir", () =>
                  steps.form({
                    channel: "purchasing.order.setDueDate",
                    title: "Beklenen tarihi değiştir",
                    submitLabel: "Kaydet",
                    done: "Beklenen tarih değişti.",
                    canUndo: true,
                    fields: {
                      dueOn: {
                        kind: "date",
                        label: "Yeni tarih",
                        required: true,
                      },
                    },
                    initial: { dueOn: row["due_on"] },
                    input: (values) => ({ ...order, ...values }),
                  })
                ),
                act("close", "Kapat", () =>
                  steps.because({
                    channel: "purchasing.order.close",
                    isOptional: true,
                    title: "Siparişi kapat",
                    description: "Kalan miktar beklenmeyecek.",
                    submitLabel: "Kapat",
                    done: "Sipariş kapatıldı.",
                    input: (reason) => ({ ...order, reason }),
                  })
                ),
                act(
                  "cancel",
                  "İptal et",
                  () =>
                    steps.because({
                      channel: "purchasing.order.cancel",
                      isOptional: true,
                      title: "Siparişi iptal et",
                      submitLabel: "İptal et",
                      done: "Sipariş iptal edildi.",
                      input: (reason) => ({ ...order, reason }),
                    }),
                  { isDanger: true }
                ),
              ]
            : []),
          ...(status === "closed"
            ? [
                act("reopen", "Yeniden aç", () =>
                  steps.go({
                    channel: "purchasing.order.reopen",
                    input: order,
                    done: "Sipariş yeniden açıldı.",
                  })
                ),
              ]
            : []),
        ]}
        {...tabs}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <ContentCard>
                  <Facts
                    record="purchase_order"
                    row={row}
                    fields={[
                      "contact_name",
                      "contact_phone",
                      "date",
                      "due_on",
                      "total",
                      ...(row["discount"] === null ? [] : ["discount"]),
                      "received_rate",
                      "note",
                    ]}
                    links={{
                      contact_name: () =>
                        navigation.navigate({
                          view: "contact",
                          id: row["contact"] as string,
                        }),
                    }}
                  />
                </ContentCard>
                {isDraft ? (
                  <DraftLines
                    open={open.lines}
                    record="purchase_order"
                    row={row}
                    goods={lines}
                    onChanged={load.reload}
                  />
                ) : (
                  <Lines<Line>
                    title="Satırlar"
                    rows={lines}
                    keyOf={({ line }) => line}
                    empty="Satır yok."
                    columns={[
                      col(
                        "name",
                        "Ürün",
                        ({ name, product }) => (
                          <Link view="product" id={product} text={name} />
                        ),
                        FIXED
                      ),
                      col(
                        "ordered",
                        "Sipariş",
                        ({ ordered, unit }) => quantity(ordered, unit),
                        NUMERIC
                      ),
                      col(
                        "received",
                        "Gelen",
                        ({ received, receivedRate, unit }) =>
                          `${quantity(received, unit)} (${formatPercent(receivedRate / 100)})`,
                        NUMERIC
                      ),
                      col(
                        "left",
                        "Kalan",
                        ({ left, unit }) => quantity(left, unit),
                        NUMERIC
                      ),
                      col(
                        "price",
                        "Birim fiyat (KDV hariç)",
                        ({ unitPrice }) => amount(unitPrice),
                        MONEY
                      ),
                      col(
                        "amount",
                        "Tutar (KDV hariç)",
                        (line) => amount(line.amount * 100),
                        MONEY
                      ),
                    ]}
                  />
                )}
                <OrderVat
                  channel="purchasing.order"
                  order={id}
                  version={row.version}
                  isDraft={isDraft}
                  hasDiscount={canDiscount(row)}
                  isSupplier
                  onSaved={load.reload}
                />
              </>
            ),
          },
          {
            id: "receipts",
            label: "Mal kabuller",
            frame: "cards",
            content: (
              <Related
                record="receipt"
                title="Mal kabuller"
                filters={{ order: [id] }}
                columns={[
                  "work",
                  "total",
                  "status",
                  "date",
                  "number",
                  "dispatch_no",
                ]}
                empty="Bu siparişten mal gelmedi."
              />
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export { PurchaseOrderPage, PurchasingPage };
