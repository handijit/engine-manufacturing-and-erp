import { today } from "@handijitcom/date";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import type { Load } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  NewRecordPage,
  PatternState,
  RecordPage,
  useLanding,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  OUTPUT,
  RECEIPT_STATUS_OPTIONS,
  SHIPMENT_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { FormGrid, toast } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { useFields } from "../form";
import type { ActionValues } from "../form";
import { askDispatchNo, LabelsDialog } from "../goods";
import {
  day,
  Facts,
  loadingRecord,
  price,
  quantity,
  refusal,
  statusOf,
} from "../kit";
import type { Row } from "../kit";
import { act, col, FIXED, Lines, Link, MOVED, Related, useTab } from "../parts";
import { supplierOnly } from "../refs";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";

type OrderLine = {
  readonly product: string;
  readonly left: number;
  readonly unitPrice: number | null;
};
const PAPER = ["contact", "date", "dispatchNo", "lines"] as const;
const MORE = ["note"] as const;

const ReceiptForm = ({
  initial: read,
  order,
  reads,
}: {
  readonly order: string | undefined;
  readonly initial: ActionValues;
  readonly reads: readonly Load<unknown>[];
}): ReactElement => {
  // Read again after a restore, the order does not write over what is being typed.
  const [initial] = useState(read);
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const { call } = useEngine();
  const [isPosted, setPosted] = useState(false);
  const form = useFields({
    fields: {
      contact: {
        kind: "ref",
        label: "Tedarikçi",
        record: "contact",
        display: "name",
        table: "party_contact",
        required: true,
      },
      date: { kind: "date", label: "Tarih", required: true },
      dispatchNo: {
        kind: "text",
        label: "Tedarikçinin irsaliye no'su",
        maxLength: 40,
      },
      lines: {
        kind: "rows",
        label: "Gelen ürünler",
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
          lotNo: { kind: "text", label: "Lot no" },
          expiresOn: { kind: "date", label: "Tüketim tarihi" },
          unitPrice: {
            kind: "number",
            label: "Birim fiyat (KDV hariç)",
            scale: "price4",
            min: 0,
          },
          warehouse: {
            kind: "ref",
            label: "Depo",
            record: "warehouse",
            display: "name",
            table: "stock_warehouse",
          },
        },
        help: "Lot no boşsa program verir. Depo boşsa ürünün deposuna girer.",
      },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    },
    renderField: supplierOnly,
    initial,
  });
  return (
    <NewRecordPage
      title="Mal kabul"
      testId="new-receipt"
      saveLabel="Kabul et"
      isDirty={!isPosted && form.values !== initial}
      onCancel={() =>
        navigation.navigate(
          order === undefined
            ? { view: "stock", tab: "receipts" }
            : { view: "purchase-order", id: order }
        )
      }
      onSave={async () => {
        const values = form.read();
        try {
          const answer = await call<{
            readonly id: string;
            readonly number: string;
          }>("stock.receipt.post", {
            ...values,
            order: order ?? null,
            dispatchNo: values["dispatchNo"] ?? "",
            note: values["note"] ?? "",
            lines: (values["lines"] as readonly ActionValues[]).map((line) => ({
              ...line,
              lotNo: line["lotNo"] ?? "",
            })),
          });
          setPosted(true);
          toast.success(`${answer.number} kabul edildi, stok arttı.`);
          land({ view: "receipt", id: answer.id }, "replace");
        } catch (failure) {
          const said = form.refuse(failure);
          throw said === null ? refusal("İşaretli alanı düzeltin.") : failure;
        }
      }}
      reads={[...reads, ...form.reads]}
      validate={() => (form.isValid() ? null : "İşaretli alanları düzeltin.")}
      hasMoreProblem={form.hasProblem(MORE)}
      more={<FormGrid>{form.draw({ keys: MORE })}</FormGrid>}
    >
      <FormGrid>{form.draw({ keys: PAPER })}</FormGrid>
    </NewRecordPage>
  );
};

/** Mal kabul: what a supplier brought, with its lots; of an order it starts from what is left. */
const NewReceiptPage: FC<{
  readonly order?: string;
  readonly contact?: string;
}> = ({ contact, order }) => {
  const { call } = useEngine();
  const load = useLoad(async (): Promise<ActionValues> => {
    if (order === undefined)
      return {
        ...(contact === undefined ? {} : { contact }),
        date: today(),
        lines: [{}],
      };
    const [row, lines] = await Promise.all([
      call<Row>("purchasing.order:get", order),
      call<readonly OrderLine[]>("purchasing.order.detail", { order }),
    ]);
    return {
      contact: row["contact"],
      date: today(),
      lines: lines
        .filter(({ left }) => left > 0)
        .map(({ left, product, unitPrice }) => ({
          product,
          quantity: left,
          unitPrice,
        })),
    };
  }, [contact, order]);
  return (
    <PatternState
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      {load.data === null ? null : (
        <ReceiptForm order={order} initial={load.data} reads={[load]} />
      )}
    </PatternState>
  );
};

type Moved = {
  readonly id: string;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number;
  readonly unitCost: number;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
  readonly warehouse: string;
};
/** What a paper moved, with the lots and the warehouses. */
const MovedTable = ({
  lines,
}: {
  readonly lines: readonly Moved[];
}): ReactElement => (
  <Lines<Moved>
    title="Ürünler"
    rows={lines}
    keyOf={({ id }) => id}
    empty="Satır yok."
    columns={[
      col(
        "name",
        "Ürün",
        ({ name, product }) => <Link view="product" id={product} text={name} />,
        FIXED
      ),
      col(
        "lot",
        "Lot",
        ({ lot, lotNo }) => <Link view="lot" id={lot} text={lotNo} />,
        FIXED
      ),
      col("date", "Tüketim tarihi", ({ expiresOn }) => day(expiresOn)),
      col("warehouse", "Depo", ({ warehouse }) => warehouse),
      col(
        "quantity",
        "Miktar",
        (line) => quantity(line.quantity, line.unit),
        MOVED
      ),
      col(
        "price",
        "Birim fiyat (KDV hariç)",
        ({ unitCost }) => price(unitCost),
        { ...MOVED, isMoney: true }
      ),
    ]}
  />
);

/** A receipt: what came, its lots, their labels and the controls they wait for. */
const ReceiptPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const tabs = useTab(tab);
  const navigation = useNavigation<Route>();
  const { call, has, print } = useEngine();
  const load = useRecord("receipt", id, () =>
    call<readonly Moved[]>("stock.receipt.detail", { id })
  );
  const steps = useSteps(load.reload);
  const back = {
    label: "Mal kabuller",
    onClick: () => navigation.navigate({ view: "stock", tab: "receipts" }),
  };
  if (load.data === null)
    return (
      <RecordPage {...loadingRecord({ title: "Mal kabul", back, load })} />
    );
  const { detail: lines, row } = load.data;
  const number = row["number"] as string;
  const isLive = row["status"] === "posted";
  const lots = [...new Set(lines.flatMap(({ lot }) => lot ?? []))];
  return (
    <>
      <RecordPage
        {...tabs}
        testId="receipt"
        title={`${number} · ${row["contact_name"] as string}`}
        reference={number}
        status={statusOf(
          "receipt",
          RECEIPT_STATUS_OPTIONS,
          row["status"] as string
        )}
        meta={day(row["date"])}
        back={back}
        {...(isLive && lots.length > 0
          ? {
              nextStep: {
                label: "Lot etiketi bas",
                isWrite: false,
                onClick: () =>
                  steps.show(
                    <LabelsDialog kind="lot" ids={lots} onClose={steps.close} />
                  ),
              },
            }
          : {})}
        actions={[
          act(
            "print",
            "Mal kabul fişini yazdır",
            () => print({ output: OUTPUT.receiptSlip, record: id }),
            { isWrite: false }
          ),
          ...(isLive
            ? [
                act(
                  "cancel",
                  "İptal et",
                  () =>
                    steps.because({
                      channel: "stock.receipt.cancel",
                      isOptional: true,
                      title: "Mal kabulü iptal et",
                      description: "Giren ürünler stoktan geri çıkar.",
                      submitLabel: "İptal et",
                      done: "Mal kabul iptal edildi.",
                      input: (reason) => ({ id, reason }),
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
            frame: "cards",
            content: (
              <>
                <ContentCard>
                  <Facts
                    record="receipt"
                    row={row}
                    fields={[
                      "contact_name",
                      "contact_phone",
                      "date",
                      "total",
                      "dispatch_no",
                      "order_number",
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
                          view: "purchase-order",
                          id: row["order"] as string,
                        }),
                    }}
                  />
                </ContentCard>
                <MovedTable lines={lines} />
              </>
            ),
          },
          ...(has("quality") && lots.length > 0
            ? [
                {
                  id: "quality",
                  label: "Kalite",
                  frame: "cards" as const,
                  content: (
                    <Related
                      record="inspection"
                      title="Kontroller"
                      filters={{ lot: lots }}
                      columns={[
                        "product_name",
                        "lot_no",
                        "result",
                        "opened_at",
                        "completed_at",
                        "inspector_name",
                        "code",
                      ]}
                      empty="Gelen ürünlerin kontrol planı yok."
                    />
                  ),
                },
              ]
            : []),
        ]}
      />
      {steps.dialog}
    </>
  );
};

/** Tedarikçiye iade: what went back and why. */
const SupplierReturnPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const { call, print } = useEngine();
  const load = useRecord("supplier_return", id, () =>
    call<readonly Moved[]>("stock.return.detail", { id })
  );
  const steps = useSteps(load.reload);
  const back = {
    label: "İadeler",
    onClick: () => navigation.navigate({ view: "stock", tab: "returns" }),
  };
  if (load.data === null)
    return (
      <RecordPage
        {...loadingRecord({ title: "Tedarikçiye iade", back, load })}
      />
    );
  const { detail: lines, row } = load.data;
  const number = row["number"] as string;
  const isLive = row["status"] === "posted";
  return (
    <>
      <RecordPage
        testId="supplier-return"
        title={`${number} · ${row["contact_name"] as string}`}
        reference={number}
        status={statusOf(
          "supplier_return",
          SHIPMENT_STATUS_OPTIONS,
          row["status"] as string
        )}
        meta={day(row["date"])}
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
                    "stock.return.setDispatchNo",
                    { id },
                    row["dispatch_no"]
                  )
                ),
                act(
                  "cancel",
                  "İptal et",
                  () =>
                    steps.because({
                      channel: "stock.return.cancel",
                      isOptional: true,
                      title: "İadeyi iptal et",
                      description: "Giden ürünler stoğa geri girer.",
                      submitLabel: "İptal et",
                      done: "İade iptal edildi.",
                      input: (reason) => ({ id, reason }),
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
            frame: "cards",
            content: (
              <>
                <ContentCard>
                  <Facts
                    record="supplier_return"
                    row={row}
                    fields={[
                      "contact_name",
                      "contact_phone",
                      "date",
                      "dispatch_no",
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
                <MovedTable lines={lines} />
              </>
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export { NewReceiptPage, ReceiptPage, SupplierReturnPage };
