import { today } from "@handijitcom/date";
import { useEngine } from "@handijitcom/app-kit/program-react";
import { RecordPage, useNavigation } from "@handijitcom/app-kit/react";
import { ConfirmDialog } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import { CUSTOMERS, Facts, loadingRecord, SUPPLIERS } from "../kit";
import { knownBy } from "../known";
import { RecordList } from "../list";
import type { Frame } from "../list";
import { act, Related, useTab } from "../parts";
import { customerOnly, firmOf, supplierOnly } from "../refs";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";

const FIELDS = [
  "name",
  "kind",
  "phone",
  "email",
  "tax_number",
  "tax_office",
  "address",
  "district",
  "city",
  "notes",
] as const;

/** Müşteriler and Tedarikçiler: the same card, each on the page of its side of the trade. */
const ContactList = ({
  frame,
  side,
}: {
  readonly frame: Frame;
  readonly side: "customer" | "supplier";
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const steps = useSteps(() => undefined);
  const isCustomer = side === "customer";
  const word = isCustomer ? "müşteri" : "tedarikçi";
  return (
    <RecordList
      frame={frame}
      record="contact"
      label={isCustomer ? "Müşteriler" : "Tedarikçiler"}
      fixed={{
        kind: isCustomer ? ["customer"] : ["supplier", "subcontractor"],
      }}
      columns={[
        "name",
        "last_work",
        "open_orders",
        "last_on",
        "phone",
        ...(isCustomer ? [] : ["kind"]),
        "city",
        "tax_number",
      ]}
      placeholder="Ad, telefon ya da vergi no"
      empty={{ title: `Henüz ${word} yok.` }}
      add={{
        label: `Yeni ${word}`,
        isWrite: true,
        onClick: () =>
          steps.record({
            record: "contact",
            title: `Yeni ${word}`,
            size: "standard",
            initial: { kind: side },
            renderField: knownBy("party.contact", ["name", "phone"], (id) => {
              steps.close();
              navigation.navigate({ view: "contact", id });
            }),
            onSaved: ({ id }) => navigation.navigate({ view: "contact", id }),
          }),
      }}
      onOpen={({ id }) => navigation.navigate({ view: "contact", id })}
    >
      {() => steps.dialog}
    </RecordList>
  );
};

type Merged = { readonly id: string; readonly name: string };

/** A firm: who it is and the papers with it. */
const ContactPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const tabs = useTab(tab);
  const navigation = useNavigation<Route>();
  const { call, has } = useEngine();
  const load = useRecord("contact", id, () =>
    call<Merged | null>("party.contact.merged", { contact: id })
  );
  const steps = useSteps(load.reload);
  const isCustomer = load.data?.row["kind"] === "customer";
  const list: Route = isCustomer
    ? { view: "orders", tab: "customers" }
    : { view: "purchasing", tab: "suppliers" };
  const back = {
    label: isCustomer ? "Müşteriler" : "Tedarikçiler",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Firma", back, load })} />;
  const { detail: merged, row } = load.data;
  const filters = { contact: [id] };
  const name = row["name"] as string;
  return (
    <>
      <RecordPage
        {...tabs}
        testId="contact"
        title={name}
        back={back}
        secondaryActions={[
          act("edit", "Düzenle", () =>
            steps.record({
              record: "contact",
              title: "Firmayı düzenle",
              size: "standard",
              row,
            })
          ),
          ...(isCustomer
            ? [
                act("order", "Yeni sipariş", () =>
                  steps.record({
                    record: "customer_order",
                    title: "Yeni sipariş",
                    size: "document",
                    initial: { contact: id, date: today() },
                    renderField: customerOnly,
                    onSaved: (saved) =>
                      navigation.navigate({ view: "order", id: saved.id }),
                  })
                ),
              ]
            : [
                act("receive", "Mal kabul", () =>
                  navigation.navigate({ view: "new-receipt", contact: id })
                ),
                ...(has("purchasing")
                  ? [
                      act("order", "Yeni alış siparişi", () =>
                        steps.record({
                          record: "purchase_order",
                          title: "Yeni alış siparişi",
                          size: "document",
                          initial: { contact: id, date: today() },
                          renderField: supplierOnly,
                          onSaved: (saved) =>
                            navigation.navigate({
                              view: "purchase-order",
                              id: saved.id,
                            }),
                        })
                      ),
                    ]
                  : []),
              ]),
        ]}
        actions={[
          act("merge", "Başka kayıtla birleştir", () =>
            steps.form({
              channel: "party.contact.merge",
              title: "Kayıtları birleştir",
              description: `Aynı firma iki kez yazılmışsa: seçilen kaydın bütün işlemleri ${name} kaydına geçer, o kayıt kapanır. Yanlış kaydı seçtiyseniz, ${name} kaydına yeni bir işlem yazılana kadar “Birleştirmeyi geri al” ile dönersiniz.`,
              submitLabel: "Birleştir",
              done: "İki kayıt birleştirildi.",
              fields: {
                merge: {
                  kind: "ref",
                  label: "Kapanacak kayıt",
                  record: "contact",
                  display: "name",
                  table: "party_contact",
                  required: true,
                },
              },
              renderField: {
                merge: firmOf(
                  "Kapanacak kayıt",
                  isCustomer ? CUSTOMERS : SUPPLIERS,
                  false
                ),
              },
              input: (values) => ({ ...values, keep: id }),
            })
          ),
          ...(merged === null
            ? []
            : [
                act("unmerge", "Birleştirmeyi geri al", () =>
                  steps.show(
                    <ConfirmDialog
                      isOpen
                      title="Birleştirme geri alınsın mı?"
                      description={`${merged.name} yeniden açılır; kendi belgeleri ve işlemleri ona döner.`}
                      confirmLabel="Birleştirmeyi geri al"
                      onClose={steps.close}
                      onConfirm={async () => {
                        await steps.go({
                          channel: "party.contact.unmerge",
                          input: { merge: merged.id },
                          done: `Birleştirme geri alındı, ${merged.name} yeniden açıldı.`,
                        });
                        steps.close();
                      }}
                    />
                  )
                ),
              ]),
          act(
            "remove",
            "Sil",
            () =>
              steps.go({
                channel: "party.contact:remove",
                input: { id, version: row.version },
                done: `${name} silindi.`,
                undoneTo: { view: "contact", id },
                then: () => navigation.replace(list),
              }),
            { isDanger: true }
          ),
        ]}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            content: <Facts record="contact" row={row} fields={FIELDS} />,
          },
          ...(isCustomer
            ? [
                {
                  id: "orders",
                  label: "Siparişler",
                  frame: "cards" as const,
                  content: (
                    <Related
                      record="customer_order"
                      title="Siparişler"
                      filters={filters}
                      columns={[
                        "work",
                        "total",
                        "discount",
                        "made_rate",
                        "shipped_rate",
                        "status",
                        "due_on",
                        "number",
                        "date",
                        "customer_ref",
                      ]}
                      empty="Bu müşterinin siparişi yok."
                    />
                  ),
                },
                {
                  id: "shipments",
                  label: "Sevkler",
                  frame: "cards" as const,
                  content: (
                    <Related
                      record="shipment"
                      title="Sevkler"
                      filters={filters}
                      columns={[
                        "work",
                        "total",
                        "status",
                        "date",
                        "number",
                        "order_number",
                        "dispatch_no",
                      ]}
                      empty="Bu müşteriye sevk yok."
                    />
                  ),
                },
              ]
            : [
                ...(has("purchasing")
                  ? [
                      {
                        id: "orders",
                        label: "Alış siparişleri",
                        frame: "cards" as const,
                        content: (
                          <Related
                            record="purchase_order"
                            title="Alış siparişleri"
                            filters={filters}
                            columns={[
                              "work",
                              "total",
                              "discount",
                              "received_rate",
                              "status",
                              "due_on",
                              "number",
                              "date",
                            ]}
                            empty="Bu tedarikçiye verilen sipariş yok."
                          />
                        ),
                      },
                    ]
                  : []),
                {
                  id: "receipts",
                  label: "Mal kabuller",
                  frame: "cards" as const,
                  content: (
                    <Related
                      record="receipt"
                      title="Mal kabuller"
                      filters={filters}
                      columns={[
                        "work",
                        "total",
                        "status",
                        "date",
                        "number",
                        "order_number",
                        "dispatch_no",
                      ]}
                      empty="Bu tedarikçiden mal kabul yok."
                    />
                  ),
                },
                {
                  id: "returns",
                  label: "İadeler",
                  frame: "cards" as const,
                  content: (
                    <Related
                      record="supplier_return"
                      title="İadeler"
                      filters={filters}
                      columns={[
                        "work",
                        "note",
                        "status",
                        "date",
                        "number",
                        "dispatch_no",
                      ]}
                      empty="Bu tedarikçiye iade yok."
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

export { ContactList, ContactPage };
