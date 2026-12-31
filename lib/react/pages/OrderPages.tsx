import { today } from "@handijitcom/date";
import { RecordPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  CUSTOMER_ORDER_STATUS_OPTIONS,
  OUTPUT,
  SHIPMENT_STATUS_OPTIONS,
  WORK_ORDER_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { formatPercent, toast } from "@handijitcom/ui";
import type { FC } from "react";

import { askDispatchNo } from "../goods";
import {
  Badge,
  CUSTOMERS,
  Facts,
  loadingRecord,
  amount,
  NONE,
  quantity,
  statusOf,
  textOfField,
  useDefinition,
} from "../kit";
import { RecordList } from "../list";
import { DraftLines } from "../order-lines";
import { canDiscount } from "../discount";
import { OrderVat } from "../order-vat";
import {
  act,
  col,
  FIXED,
  Lines,
  Link,
  MONEY,
  MOVED,
  NUMERIC,
  Related,
  useListTabs,
  useTab,
} from "../parts";
import { useOpenLines } from "../rows-table";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";
import { customerOnly } from "../refs";
import { ContactList } from "./ContactPages";

const ORDER_COLUMNS = [
  "contact_name",
  "work",
  "total",
  "discount",
  "made_rate",
  "shipped_rate",
  "status",
  "due_on",
  "number",
  "date",
  "contact_phone",
  "customer_ref",
] as const;

/** Siparişler: what customers want, how far each is, what was sent, and the customers. */
const OrdersPage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const steps = useSteps(() => undefined);
  const {
    current,
    filters: fixed,
    frame,
  } = useListTabs({
    view: "orders",
    title: "Siparişler",
    tab,
    items: [
      {
        id: "open",
        label: "Açık",
        record: "orders.order",
        filters: { status: ["draft", "open"] },
      },
      {
        id: "in-production",
        label: "Üretimde",
        record: "orders.order",
        filters: { status: ["in_production"] },
      },
      {
        id: "ready",
        label: "Sevke hazır",
        record: "orders.order",
        filters: { status: ["ready"] },
      },
      {
        id: "shipped",
        label: "Sevk edildi",
        record: "orders.order",
        filters: { status: ["shipped"] },
      },
      { id: "all", label: "Tümü", record: "orders.order" },
      { id: "shipments", label: "Sevkler", record: "orders.shipment" },
      {
        id: "customers",
        label: "Müşteriler",
        record: "party.contact",
        filters: CUSTOMERS,
      },
    ],
  });
  if (current === "customers")
    return <ContactList frame={frame} side="customer" />;
  if (current === "shipments")
    return (
      <RecordList
        key={current}
        frame={frame}
        record="shipment"
        label="Sevkler"
        columns={[
          "contact_name",
          "work",
          "total",
          "status",
          "date",
          "number",
          "order_number",
          "package_count",
          "dispatch_no",
          "plate",
          "contact_phone",
        ]}
        placeholder="Sevk no, irsaliye no ya da müşteri"
        empty={{
          title: "Henüz sevk yok.",
          description: "Siparişin sayfasından ya da buradan sevk edin.",
        }}
        add={{
          label: "Sevk et",
          isNew: true,
          isWrite: true,
          onClick: () => navigation.navigate({ view: "new-shipment" }),
        }}
        onOpen={({ id }) => navigation.navigate({ view: "shipment", id })}
      />
    );
  return (
    <RecordList
      key={current}
      frame={frame}
      record="customer_order"
      label="Siparişler"
      fixed={fixed}
      filters={filters}
      columns={ORDER_COLUMNS}
      // What waits is by its termin; among what is finished the last one is looked for.
      order={
        current === "shipped" || current === "all"
          ? { field: "due_on", direction: "desc" }
          : undefined
      }
      placeholder="Sipariş no ya da müşteri"
      empty={{
        title:
          current === "ready" ? "Sevke hazır sipariş yok." : "Sipariş yok.",
        description: "Siparişi yazın; üretim emri ondan açılır.",
      }}
      add={{
        label: "Yeni sipariş",
        isWrite: true,
        onClick: () =>
          steps.record({
            record: "customer_order",
            title: "Yeni sipariş",
            size: "document",
            initial: { date: today() },
            renderField: customerOnly,
            onSaved: ({ id }) => navigation.navigate({ view: "order", id }),
          }),
      }}
      onOpen={({ id }) => navigation.navigate({ view: "order", id })}
    >
      {() => steps.dialog}
    </RecordList>
  );
};

type Progress = {
  readonly line: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly ordered: number;
  readonly unitPrice: number;
  readonly amount: number;
  readonly planned: number;
  readonly made: number;
  /** Null while no work order makes the line. */
  readonly madeRate: number | null;
  readonly shipped: number;
  readonly left: number;
  readonly inStock: number;
  /** What no running order and no free stock will cover. */
  readonly toMake: number;
  readonly workOrders: readonly {
    readonly id: string;
    readonly code: string;
    readonly status: string;
    readonly planned: number;
    readonly made: number;
    readonly operation: string | null;
  }[];
};

/** Whether an order still needs a work order. */
const isToMake = ({ toMake }: Progress): boolean => toMake > 0;

/** A customer's order: its lines, the work orders made for them and what was sent. */
const OrderPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const { fields } = useDefinition("customer_order");
  const open = useOpenLines();
  const tabs = useTab(tab, open.keep);
  const load = useRecord("customer_order", id, () =>
    call<readonly Progress[]>("orders.progress", { order: id })
  );
  const steps = useSteps(load.reload);
  const list: Route = { view: "orders" };
  const back = {
    label: "Siparişler",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Sipariş", back, load })} />;
  const { detail: lines, row } = load.data;
  const status = row["status"] as string;
  const isDraft = status === "draft";
  const isLive = !["cancelled", "closed", "shipped"].includes(status);
  const number = (row["number"] ?? "Sipariş taslağı") as string;
  const order = { order: id };
  const ship = (): void =>
    navigation.navigate({ view: "new-shipment", order: id });
  /** The lines typed so far go with the step. */
  const kept =
    (step: () => Promise<void> | void) => async (): Promise<void> => {
      if (await open.keep()) await step();
    };
  const make = (isToStart: boolean): Promise<void> =>
    steps.go({
      channel: "orders.order.createWorkOrders",
      input: { ...order, isToStart },
      done: isToStart
        ? "Üretim emri açıldı, sıraya girdi."
        : "Taslak üretim emri açıldı.",
      then: ({
        orders,
        withoutRecipe,
      }: {
        readonly orders: readonly { readonly id: string }[];
        readonly withoutRecipe: readonly string[];
      }) => {
        if (withoutRecipe.length > 0)
          toast.warning(
            `Reçetesi olmadığı için emri açılmadı: ${withoutRecipe.join(", ")}.`
          );
        const [first] = orders;
        if (orders.length === 1 && first !== undefined)
          navigation.navigate({ view: "work-order", id: first.id });
        else load.reload();
      },
    });
  const works = lines.flatMap(({ name, unit, workOrders }) =>
    workOrders.map((work) => ({ ...work, name, unit }))
  );
  return (
    <>
      <RecordPage
        testId="order"
        title={`${number} · ${row["contact_name"] as string}`}
        reference={number}
        status={statusOf(
          "customer_order",
          CUSTOMER_ORDER_STATUS_OPTIONS,
          status
        )}
        meta={`${row["total"] === null ? "" : `${textOfField(fields["total"] as never, row["total"], row)} + KDV · `}Termin ${textOfField(fields["due_on"] as never, row["due_on"], row)}${row["is_late"] === true ? " · termini geçti" : ""}`}
        back={back}
        {...(!isLive
          ? {}
          : lines.some(isToMake)
            ? {
                nextStep: {
                  label: "Üretim emri aç",
                  isWrite: true,
                  onClick: kept(() => make(true)),
                },
              }
            : lines.some(({ inStock, left }) => left > 0 && inStock > 0)
              ? { nextStep: { label: "Sevk et", isWrite: true, onClick: ship } }
              : {})}
        secondaryActions={
          isDraft
            ? [
                act(
                  "confirm",
                  "Onayla",
                  kept(() =>
                    steps.go({
                      channel: "orders.order.confirm",
                      input: order,
                      done: "Sipariş onaylandı.",
                    })
                  )
                ),
                act("edit", "Düzenle", () =>
                  steps.record({
                    record: "customer_order",
                    title: "Siparişi düzenle",
                    size: "document",
                    row,
                    renderField: customerOnly,
                  })
                ),
              ]
            : isLive
              ? [act("ship", "Sevk et", ship)]
              : []
        }
        actions={[
          ...(isLive && lines.some(isToMake)
            ? [
                act(
                  "draft",
                  "Taslak üretim emri aç",
                  kept(() => make(false))
                ),
              ]
            : []),
          ...(isDraft
            ? [
                act(
                  "remove",
                  "Sil",
                  () =>
                    steps.go({
                      channel: "orders.order:remove",
                      input: { id, version: row.version },
                      done: "Sipariş taslağı silindi.",
                      undoneTo: { view: "order", id },
                      then: () => navigation.replace(list),
                    }),
                  { isDanger: true }
                ),
              ]
            : []),
          ...(isLive && !isDraft
            ? [
                act("due", "Termini değiştir", () =>
                  steps.form({
                    channel: "orders.order.setDueDate",
                    title: "Termini değiştir",
                    submitLabel: "Kaydet",
                    done: "Termin değişti.",
                    canUndo: true,
                    fields: {
                      dueOn: {
                        kind: "date",
                        label: "Yeni termin",
                        required: true,
                      },
                    },
                    initial: { dueOn: row["due_on"] },
                    input: (values) => ({ ...order, ...values }),
                  })
                ),
                act("close", "Kapat", () =>
                  steps.because({
                    channel: "orders.order.close",
                    isOptional: true,
                    title: "Siparişi kapat",
                    description: "Kalan miktar gönderilmeyecek.",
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
                      channel: "orders.order.cancel",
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
                    channel: "orders.order.reopen",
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
            content: (
              <Facts
                record="customer_order"
                row={row}
                fields={[
                  "number",
                  "contact_name",
                  "contact_phone",
                  "customer_ref",
                  "date",
                  "due_on",
                  "total",
                  ...(row["discount"] === null ? [] : ["discount"]),
                  "made_rate",
                  "shipped_rate",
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
            ),
          },
          {
            id: "lines",
            label: "Satırlar",
            count: lines.length,
            frame: "cards",
            content: (
              <>
                {isDraft ? (
                  <DraftLines
                    open={open.lines}
                    record="customer_order"
                    row={row}
                    goods={lines}
                    onChanged={load.reload}
                  />
                ) : (
                  <Lines<Progress>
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
                      col(
                        "made",
                        "Üretilen",
                        ({ made, madeRate, unit }) =>
                          madeRate === null
                            ? NONE
                            : `${quantity(made, unit)} (${formatPercent(madeRate / 100)})`,
                        NUMERIC
                      ),
                      col(
                        "shipped",
                        "Sevk edilen",
                        ({ shipped, unit }) => quantity(shipped, unit),
                        NUMERIC
                      ),
                      col(
                        "left",
                        "Kalan",
                        ({ left, unit }) => quantity(left, unit),
                        NUMERIC
                      ),
                      col(
                        "stock",
                        "Kullanılabilir stok",
                        ({ inStock, unit }) => quantity(inStock, unit),
                        NUMERIC
                      ),
                    ]}
                  />
                )}
                <OrderVat
                  channel="orders.order"
                  order={id}
                  version={row.version}
                  isDraft={isDraft}
                  hasDiscount={canDiscount(row)}
                  onSaved={load.reload}
                />
              </>
            ),
          },
          {
            id: "production",
            label: "Üretim",
            count: works.length,
            frame: "cards",
            content: (
              <Lines<(typeof works)[number]>
                title="Üretim emirleri"
                rows={works}
                keyOf={(work) => work.id}
                empty="Bu sipariş için üretim emri açılmadı."
                onOpen={(work) =>
                  navigation.navigate({ view: "work-order", id: work.id })
                }
                columns={[
                  col(
                    "code",
                    "No",
                    ({ code, id: work }) => (
                      <Link view="work-order" id={work} text={code} />
                    ),
                    FIXED
                  ),
                  col("name", "Ürün", ({ name }) => name),
                  col(
                    "planned",
                    "Miktar",
                    ({ planned, unit }) => quantity(planned, unit),
                    NUMERIC
                  ),
                  col(
                    "made",
                    "Üretilen",
                    ({ made, unit }) => quantity(made, unit),
                    NUMERIC
                  ),
                  col(
                    "operation",
                    "Sıradaki operasyon",
                    ({ operation }) => operation ?? NONE
                  ),
                  col("status", "Durum", (work) => (
                    <Badge
                      {...statusOf(
                        "work_order",
                        WORK_ORDER_STATUS_OPTIONS,
                        work.status
                      )}
                    />
                  )),
                ]}
              />
            ),
          },
          {
            id: "shipments",
            label: "Sevk",
            frame: "cards",
            content: (
              <Related
                record="shipment"
                title="Sevkler"
                filters={{ order: [id] }}
                columns={[
                  "work",
                  "total",
                  "status",
                  "date",
                  "number",
                  "package_count",
                  "dispatch_no",
                  "plate",
                ]}
                empty="Bu siparişten sevk yapılmadı."
              />
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

type Shipped = {
  readonly lines: readonly {
    readonly id: string;
    readonly product: string;
    readonly name: string;
    readonly unit: string;
    readonly quantity: number;
    readonly lotNo: string | null;
  }[];
  readonly packages: readonly {
    readonly id: string;
    readonly code: string;
    readonly lines: readonly {
      readonly name: string;
      readonly unit: string;
      readonly lotNo: string | null;
      readonly quantity: number;
    }[];
  }[];
};

/** A shipment: what left, in which boxes, and the number of its irsaliye. */
const ShipmentPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const tabs = useTab(tab);
  const navigation = useNavigation<Route>();
  const { call, print } = useEngine();
  const load = useRecord("shipment", id, () =>
    call<Shipped>("orders.shipment.detail", { shipment: id })
  );
  const steps = useSteps(load.reload);
  const back = {
    label: "Sevkler",
    onClick: () => navigation.navigate({ view: "orders", tab: "shipments" }),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Sevk", back, load })} />;
  const {
    detail: { lines, packages },
    row,
  } = load.data;
  const number = row["number"] as string;
  const isLive = row["status"] === "posted";
  return (
    <>
      <RecordPage
        {...tabs}
        testId="shipment"
        title={`${number} · ${row["contact_name"] as string}`}
        reference={number}
        status={statusOf(
          "shipment",
          SHIPMENT_STATUS_OPTIONS,
          row["status"] as string
        )}
        back={back}
        actions={[
          act(
            "print",
            "Sevk fişini yazdır",
            () => print({ output: OUTPUT.deliveryNote, record: id }),
            { isWrite: false }
          ),
          ...(isLive
            ? [
                act("dispatch", "İrsaliye no yaz", () =>
                  askDispatchNo(
                    steps,
                    "orders.shipment.setDispatchNo",
                    { shipment: id },
                    row["dispatch_no"]
                  )
                ),
                act(
                  "cancel",
                  "İptal et",
                  () =>
                    steps.because({
                      channel: "orders.shipment.cancel",
                      isOptional: true,
                      title: "Sevki iptal et",
                      description: "Mal stoğa, koliler listeye geri döner.",
                      submitLabel: "İptal et",
                      done: "Sevk iptal edildi.",
                      input: (reason) => ({ shipment: id, reason }),
                    }),
                  { isDanger: true }
                ),
              ]
            : []),
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            content: (
              <Facts
                record="shipment"
                row={row}
                fields={[
                  "number",
                  "contact_name",
                  "contact_phone",
                  "date",
                  "order_number",
                  "total",
                  "dispatch_no",
                  "plate",
                  "driver",
                  "note",
                ]}
                links={{
                  contact_name: () =>
                    navigation.navigate({
                      view: "contact",
                      id: row["contact"] as string,
                    }),
                  order_number: () =>
                    navigation.navigate({
                      view: "order",
                      id: row["order"] as string,
                    }),
                }}
              />
            ),
          },
          {
            id: "lines",
            label: "Satırlar",
            count: lines.length,
            frame: "cards",
            content: (
              <Lines<Shipped["lines"][number]>
                title="Satırlar"
                rows={lines}
                keyOf={(line) => line.id}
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
                  col("lot", "Lot", ({ lotNo }) => lotNo ?? NONE),
                  col(
                    "quantity",
                    "Miktar",
                    (line) => quantity(line.quantity, line.unit),
                    MOVED
                  ),
                ]}
              />
            ),
          },
          ...(packages.length === 0
            ? []
            : [
                {
                  id: "packages",
                  label: "Koliler",
                  count: packages.length,
                  frame: "cards" as const,
                  content: (
                    <Lines<Shipped["packages"][number]>
                      title="Koliler"
                      rows={packages}
                      keyOf={(box) => box.id}
                      empty="Koli yok."
                      onOpen={(box) =>
                        navigation.navigate({ view: "package", id: box.id })
                      }
                      columns={[
                        col(
                          "code",
                          "Koli",
                          ({ code, id: box }) => (
                            <Link view="package" id={box} text={code} />
                          ),
                          FIXED
                        ),
                        col("contents", "İçerik", (box) =>
                          box.lines
                            .map((line) =>
                              [
                                line.name,
                                line.lotNo,
                                quantity(line.quantity, line.unit),
                              ]
                                .filter(Boolean)
                                .join(" · ")
                            )
                            .join(", ")
                        ),
                      ]}
                    />
                  ),
                },
              ]),
        ]}
      />
      {steps.dialog}
    </>
  );
};

export { OrderPage, OrdersPage, ShipmentPage };
