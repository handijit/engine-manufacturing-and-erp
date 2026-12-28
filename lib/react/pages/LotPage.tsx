import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  labelOf,
  LOT_LIST_STATE_OPTIONS,
  LOT_STATE_OPTIONS,
  OUTPUT,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { CSSProperties, FC, ReactElement } from "react";

import { dispose, giveBack, LabelsDialog } from "../goods";
import {
  Badge,
  day,
  Facts,
  instant,
  loadingRecord,
  NONE,
  quantity,
  statusOf,
} from "../kit";
import type { Page, Row } from "../kit";
import { Movements } from "../movements";
import {
  act,
  col,
  FIXED,
  Lines,
  Link,
  MOVED,
  NUMERIC,
  Related,
  useTab,
} from "../parts";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";

type Node = {
  readonly path: string;
  readonly level: number;
  readonly order: string | null;
  readonly orderCode: string | null;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly state: string | null;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly quantity: number | null;
};
/** A shipment a lot went with. */
type Sent = {
  readonly lot: string;
  readonly lotNo: string;
  readonly shipment: string;
  readonly number: string;
  readonly date: string;
  readonly contact: string;
  readonly contactName: string;
  readonly quantity: number;
  readonly unit: string;
};
type Genealogy = {
  readonly nodes: readonly Node[];
  readonly shipments: readonly Sent[];
};
type Detail = {
  readonly places: readonly {
    readonly warehouse: string;
    readonly name: string;
    readonly quantity: number;
  }[];
  readonly decisions: readonly {
    readonly at: string;
    readonly from: string;
    readonly to: string;
    readonly note: string;
  }[];
  readonly back: Genealogy;
  readonly forward: Genealogy;
  /** The control it waits for. */
  readonly pending: string | null;
};

const lotState = (state: string | null): ReactElement | string =>
  state === null ? (
    NONE
  ) : (
    <Badge {...statusOf("lot", LOT_LIST_STATE_OPTIONS, state)} />
  );

/** The lots under a lot, level by level. */
const Tree = ({
  empty,
  nodes,
  title,
}: {
  readonly title: string;
  readonly nodes: readonly Node[];
  readonly empty: string;
}): ReactElement => (
  <Lines<Node>
    title={title}
    rows={nodes.filter(({ level }) => level > 0)}
    keyOf={({ path }) => path}
    empty={empty}
    columns={[
      col(
        "name",
        "Ürün",
        ({ level, name }) => (
          <span
            className="mfg-tree"
            style={{ "--mfg-level": level - 1 } as CSSProperties}
          >
            {name}
          </span>
        ),
        FIXED
      ),
      col(
        "lot",
        "Lot",
        ({ lot, lotNo }) => <Link view="lot" id={lot} text={lotNo} />,
        FIXED
      ),
      col("order", "Üretim emri", ({ order, orderCode }) => (
        <Link view="work-order" id={order} text={orderCode} />
      )),
      col(
        "quantity",
        "Miktar",
        (node) =>
          node.quantity === null ? NONE : quantity(node.quantity, node.unit),
        NUMERIC
      ),
      col("state", "Durum", ({ state }) => lotState(state)),
    ]}
  />
);

/** The customers lots went to. */
const SentTable = ({
  of,
  shipments,
}: {
  readonly shipments: readonly Sent[];
  /** The lot whose page this is: its own number is no link. */
  readonly of?: string;
}): ReactElement => (
  <Lines<Sent>
    title="Gittiği müşteriler"
    rows={shipments}
    keyOf={({ lot, shipment }) => `${shipment}|${lot}`}
    empty="Hiçbir müşteriye sevk edilmemiş."
    columns={[
      col(
        "contact",
        "Müşteri",
        ({ contact, contactName }) => (
          <Link view="contact" id={contact} text={contactName} />
        ),
        FIXED
      ),
      col("number", "Sevk", ({ number, shipment }) => (
        <Link view="shipment" id={shipment} text={number} />
      )),
      col("date", "Tarih", ({ date }) => day(date)),
      col("lot", "Lot", ({ lot, lotNo }) =>
        lot === of ? lotNo : <Link view="lot" id={lot} text={lotNo} />
      ),
      col(
        "quantity",
        "Miktar",
        (line) => quantity(line.quantity, line.unit),
        MOVED
      ),
    ]}
  />
);

/** Lot: what is left of it and where, what it was made of, what it went into and to whom. */
const LotPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const { call, has, print } = useEngine();
  const tabs = useTab(tab);
  const hasQuality = has("quality");
  const hasTrace = has("trace");
  const load = useRecord("lot", id, async (): Promise<Detail> => {
    const none: Genealogy = { nodes: [], shipments: [] };
    const tree = (direction: string): Promise<Genealogy> =>
      hasTrace
        ? call("trace.genealogy", { lot: id, direction })
        : Promise.resolve(none);
    const [detail, back, forward, pending] = await Promise.all([
      call<Pick<Detail, "decisions" | "places">>("stock.lot.detail", {
        lot: id,
      }),
      tree("back"),
      tree("forward"),
      hasQuality
        ? call<Page<Row>>("quality.inspection:list", {
            filters: { lot: [id], result: ["pending"] },
            limit: 1,
          })
        : null,
    ]);
    return { ...detail, back, forward, pending: pending?.rows[0]?.id ?? null };
  });
  const steps = useSteps(load.reload);
  const back = {
    label: "Lotlar",
    onClick: () => navigation.navigate({ view: "stock", tab: "lots" }),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Lot", back, load })} />;
  const { detail, row } = load.data;
  const number = row["lot_no"] as string;
  const state = row["state"] as string;
  const there = row["quantity"] as number;
  const product = row["product"] as string;
  const isExpired = row["is_expired"] === true;
  const goods = { product, lot: id, unit: row["unit"] as string, there };
  const setState = (to: string): void =>
    steps.form({
      channel: "stock.lot.setState",
      title: "Lotun durumunu değiştir",
      submitLabel: "Kaydet",
      done: "Lotun durumu değişti.",
      fields: {
        state: {
          kind: "choice",
          label: "Durum",
          required: true,
          options: LOT_STATE_OPTIONS,
        },
        note: {
          kind: "text",
          label: "Neden",
          multiline: true,
          maxLength: 1_000,
          help: "Bloke edilen lotta zorunludur.",
        },
      },
      initial: { state: to },
      input: ({ note, ...values }) => ({
        ...values,
        lot: id,
        note: note ?? "",
      }),
    });
  const { pending } = detail;
  return (
    <>
      <RecordPage
        testId="lot"
        title={`${number} · ${row["product_name"] as string}`}
        reference={number}
        status={statusOf("lot", LOT_LIST_STATE_OPTIONS, state)}
        meta={[
          `${quantity(there, row["unit"])} kaldı`,
          ...(row["expires_on"] === null
            ? []
            : [
                `Tüketim tarihi ${day(row["expires_on"])}${isExpired ? ", geçti" : ""}`,
              ]),
        ].join(" · ")}
        back={back}
        {...(pending !== null
          ? {
              nextStep: {
                label: "Kontrolü gir",
                isWrite: true,
                onClick: () =>
                  navigation.navigate({ view: "inspection", id: pending }),
              },
            }
          : state === "quarantine"
            ? {
                nextStep: {
                  label: "Serbest bırak",
                  isWrite: true,
                  onClick: () => setState("released"),
                },
              }
            : {})}
        actions={[
          act(
            "labels",
            "Etiket bas",
            () =>
              steps.show(
                <LabelsDialog kind="lot" ids={[id]} onClose={steps.close} />
              ),
            { isWrite: false }
          ),
          ...(hasTrace
            ? [
                act(
                  "print",
                  "İzlenebilirlik raporunu yazdır",
                  () => print({ output: OUTPUT.genealogy, record: id }),
                  { isWrite: false }
                ),
              ]
            : []),
          ...(state === "empty"
            ? []
            : [
                act("state", "Durumu değiştir", () =>
                  setState(state === "blocked" ? "released" : "blocked")
                ),
              ]),
          ...(hasTrace
            ? [
                act("recall", "Geri çağır", () =>
                  steps.because({
                    channel: "trace.recall.open",
                    title: `${number} lotunu geri çağır`,
                    description:
                      "Lotun girdiği bütün lotlar ve gittiği müşteriler listelenir.",
                    submitLabel: "Geri çağır",
                    done: "Geri çağırma açıldı.",
                    input: (reason) => ({ lot: id, reason }),
                    then: (recall: Row) =>
                      navigation.navigate({ view: "recall", id: recall.id }),
                  })
                ),
              ]
            : []),
          ...(there > 0
            ? [
                ...(row["supplier"] === null
                  ? []
                  : [
                      act("return", "Tedarikçiye iade et", () =>
                        giveBack(steps, navigation.navigate, {
                          contact: row["supplier"],
                          goods,
                        })
                      ),
                    ]),
                act("dispose", "İmha et", () => dispose(steps, goods), {
                  isDanger: true,
                }),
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
                    record="lot"
                    row={row}
                    fields={[
                      "product_name",
                      "quantity",
                      "came_on",
                      "produced_on",
                      "expires_on",
                      row["order"] === null ? "supplier_name" : "work_order",
                    ]}
                    links={{
                      product_name: () =>
                        navigation.navigate({ view: "product", id: product }),
                      supplier_name: () =>
                        navigation.navigate({
                          view: "contact",
                          id: row["supplier"] as string,
                        }),
                      work_order: () =>
                        navigation.navigate({
                          view: "work-order",
                          id: row["order"] as string,
                        }),
                    }}
                  />
                </ContentCard>
                <Lines<Detail["places"][number]>
                  title="Bulunduğu depolar"
                  rows={detail.places}
                  keyOf={({ warehouse }) => warehouse}
                  empty="Bu lottan stokta kalmadı."
                  columns={[
                    col("name", "Depo", ({ name }) => name, FIXED),
                    col(
                      "quantity",
                      "Miktar",
                      (place) => quantity(place.quantity, row["unit"]),
                      NUMERIC
                    ),
                  ]}
                />
              </>
            ),
          },
          ...(hasTrace
            ? [
                {
                  id: "back",
                  label: "Geriye",
                  frame: "cards" as const,
                  content: (
                    <Tree
                      title="Neyden yapıldı"
                      nodes={detail.back.nodes}
                      empty={
                        row["order"] === null
                          ? "Bu lot satın alındı; geldiği yer Özet'te yazar."
                          : "Bu lota lotla izlenen malzeme çekilmemiş."
                      }
                    />
                  ),
                },
                {
                  id: "forward",
                  label: "İleriye",
                  frame: "cards" as const,
                  content: (
                    <>
                      <Tree
                        title="Neye girdi"
                        nodes={detail.forward.nodes}
                        empty="Bu lot hiçbir üretime çekilmemiş."
                      />
                      <SentTable of={id} shipments={detail.forward.shipments} />
                    </>
                  ),
                },
              ]
            : []),
          {
            id: "quality",
            label: "Kalite",
            frame: "cards",
            content: (
              <>
                {hasQuality ? (
                  <>
                    <Related
                      record="inspection"
                      title="Kontroller"
                      filters={{ lot: [id] }}
                      columns={[
                        "result",
                        "stage",
                        "paper",
                        "opened_at",
                        "completed_at",
                        "inspector_name",
                        "code",
                      ]}
                      empty="Bu lotun kontrolü yok."
                    />
                    <Related
                      record="nonconformity"
                      title="Uygunsuzluklar"
                      filters={{ lot: [id] }}
                      columns={[
                        "description",
                        "quantity",
                        "decision",
                        "status",
                        "origin",
                        "contact_name",
                        "opened_at",
                        "code",
                      ]}
                      empty="Bu lotta uygunsuzluk yok."
                    />
                  </>
                ) : null}
                <Lines<Detail["decisions"][number]>
                  title="Durum değişiklikleri"
                  rows={detail.decisions}
                  keyOf={({ at, to }) => `${at}|${to}`}
                  empty="Lotun durumu hiç değişmedi."
                  columns={[
                    col("at", "Zaman", ({ at }) => instant(at), FIXED),
                    col(
                      "to",
                      "Durum",
                      ({ from, to }) =>
                        `${labelOf(LOT_LIST_STATE_OPTIONS, from)} → ${labelOf(LOT_LIST_STATE_OPTIONS, to)}`,
                      FIXED
                    ),
                    col("note", "Neden", ({ note }) => note || NONE),
                  ]}
                />
              </>
            ),
          },
          {
            id: "movements",
            label: "Hareketler",
            frame: "cards",
            content: <Movements of={{ lot: id }} />,
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export type { Sent };
export { LotPage, lotState, SentTable };
