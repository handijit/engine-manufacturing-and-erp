import { today } from "@handijitcom/date";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  KanbanBoard,
  ListPage,
  RecordPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import type { KanbanCard } from "@handijitcom/app-kit/react";
import {
  labelOf,
  OPERATION_EVENT_OPTIONS,
  OPERATION_STATUS_OPTIONS,
  OUTPUT,
  OUTSOURCE_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { FC, ReactElement } from "react";

import { askDispatchNo } from "../goods";
import {
  Badge,
  Badges,
  day,
  Facts,
  instant,
  loadingRecord,
  NONE,
  quantity,
  statusOf,
} from "../kit";
import type { Page, Row } from "../kit";
import { RecordList } from "../list";
import type { Frame } from "../list";
import { SmallList } from "../lists";
import { OperationButtons, operationState } from "../operations";
import type { Operation } from "../operations";
import {
  act,
  actions,
  col,
  FIXED,
  Lines,
  LineTable,
  Link,
  LOGGED,
  NUMERIC,
  RowButton,
  useListTabs,
  useTab,
} from "../parts";
import type { Route } from "../routes";
import { useWorkshop } from "../scan";
import { useRecord, useSteps } from "../steps";

/** An operation that waits or runs, in the order its station takes them. */
type Queued = {
  readonly id: string;
  readonly seq: number;
  readonly name: string;
  readonly workcenter: string;
  readonly status: string;
  readonly order: string;
  readonly code: string;
  readonly product: string;
  readonly unit: string;
  readonly planned: number;
  readonly dueOn: string | null;
  readonly good: number;
  readonly scrap: number;
  readonly isLate: number;
  readonly isDown: number;
  readonly isOutsource: number;
};
const operationOf = ({ isDown, isOutsource, ...row }: Queued): Operation => ({
  ...row,
  isDown: isDown === 1,
  isOutsource: isOutsource === 1,
});
const stateOf = (row: Queued) =>
  operationState(
    operationOf(row),
    statusOf("operation", OPERATION_STATUS_OPTIONS, row.status)
  );
const wordsOf = (row: Queued): string =>
  `${row.code} ${row.product} ${row.name}`.toLocaleLowerCase("tr-TR");

type Fault = {
  readonly workcenter: string;
  readonly name: string;
  readonly state: string;
};

/** What the two views of the stations' work are drawn from. */
const useQueue = () => {
  const { call, has } = useEngine();
  const { round } = useWorkshop();
  return useLoad(async () => {
    const [queue, stations, faults] = await Promise.all([
      call<readonly Queued[]>("workorders.queue"),
      call<Page<Row>>("bom.workcenter:list", {
        filters: { active: true },
        limit: 1_000,
      }),
      has("equipment")
        ? call<readonly Fault[]>("equipment.station.status", {})
        : [],
    ]);
    return { queue, stations: stations.rows, faults };
  }, [round]);
};

const NOTHING_WAITS = {
  title: "Bekleyen operasyon yok.",
  description: "Başlayan emirlerin operasyonları burada sıraya girer.",
} as const;

/** İş sırası: each station's work under it, dragged to the order it is done in. */
const QueueBoard = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search", "");
  const load = useQueue();
  const steps = useSteps(load.reload);
  const { faults = [], queue = [], stations = [] } = load.data ?? {};
  const shown = queue.filter((row) =>
    wordsOf(row).includes(search.trim().toLocaleLowerCase("tr-TR"))
  );
  const known = new Map(queue.map((row) => [row.id, row]));
  const faulty = new Set(
    faults
      .filter(({ state }) => state === "faulty")
      .map(({ workcenter }) => workcenter)
  );
  const move = (id: string, workcenter: string, index: number): void => {
    const its = queue
      .filter((row) => row.workcenter === workcenter && row.id !== id)
      .map((row) => row.id);
    // The place among the cards on view, put among all of the station's.
    const onView = shown.filter(
      (row) => row.workcenter === workcenter && row.id !== id
    );
    const next = onView[index];
    const place = next === undefined ? its.length : its.indexOf(next.id);
    void steps.go({
      channel: "workorders.queue.reorder",
      input: {
        workcenter,
        operations: [...its.slice(0, place), id, ...its.slice(place)],
      },
      done: "İş sırası değişti.",
      canUndo: true,
    });
  };
  return (
    <>
      <ListPage
        {...frame}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Emir no, ürün ya da operasyon",
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={shown.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={NOTHING_WAITS}
      >
        <KanbanBoard
          label="İş sırası"
          columns={stations.map(({ id, name }) => ({
            id,
            title: `${name as string}${faulty.has(id) ? " · Arızalı" : ""}`,
            emptyText: "Bekleyen iş yok.",
          }))}
          cards={shown.map((row): KanbanCard => {
            const { label, tone } = stateOf(row);
            return {
              id: row.id,
              columnId: row.workcenter,
              title: `${row.code} · ${row.name}`,
              subtitle: `${row.product} · ${quantity(row.good, row.unit)} / ${quantity(row.planned, row.unit)}`,
              meta: (
                <Badges
                  of={[
                    { label, tone },
                    row.isLate === 1 && {
                      label: "Termin geçti",
                      tone: "danger",
                    },
                  ]}
                />
              ),
            };
          })}
          canMove={(card, station) => {
            const row = known.get(card.id) as Queued;
            return station === row.workcenter ||
              ["ready", "waiting"].includes(row.status)
              ? null
              : "Başlayan operasyon başka istasyona geçmez.";
          }}
          onMove={move}
          onOpen={(id) =>
            navigation.navigate({
              view: "work-order",
              id: (known.get(id) as Queued).order,
              tab: "operations",
            })
          }
        />
      </ListPage>
      {steps.dialog}
    </>
  );
};

const RUNNING: ReadonlySet<string> = new Set([
  "running",
  "paused",
  "outsourced",
]);

/** Çalışan operasyonlar: what is on a bench now, and the record typed for it. */
const RunningList = ({ frame }: { readonly frame: Frame }): ReactElement => {
  const navigation = useNavigation<Route>();
  const [search, setSearch] = useTabState("search:outsource", "");
  const load = useQueue();
  const steps = useSteps(load.reload);
  const names = new Map(
    (load.data?.stations ?? []).map(({ id, name }) => [id, name as string])
  );
  const rows = (load.data?.queue ?? []).filter(
    (row) =>
      RUNNING.has(row.status) &&
      wordsOf(row).includes(search.trim().toLocaleLowerCase("tr-TR"))
  );
  return (
    <>
      <ListPage
        {...frame}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Emir no, ürün ya da operasyon",
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Çalışan operasyon yok.",
          description:
            "Föydeki operasyon barkodunu, ardından Başlat kartını okutun.",
        }}
      >
        <LineTable<Queued>
          title="Çalışan operasyonlar"
          rows={rows}
          keyOf={({ id }) => id}
          empty="Çalışan operasyon yok."
          onOpen={({ order }) =>
            navigation.navigate({
              view: "work-order",
              id: order,
              tab: "operations",
            })
          }
          columns={[
            col(
              "code",
              "Emir",
              ({ code, order }) => (
                <Link view="work-order" id={order} text={code} />
              ),
              FIXED
            ),
            col("name", "Operasyon", ({ name }) => name, FIXED),
            col("product", "Ürün", ({ product }) => product),
            col(
              "station",
              "İstasyon",
              ({ workcenter }) => names.get(workcenter) ?? NONE
            ),
            col("due", "Termin", ({ dueOn }) => day(dueOn)),
            col(
              "good",
              "Sağlam",
              ({ good, unit }) => quantity(good, unit),
              NUMERIC
            ),
            col(
              "scrap",
              "Fire",
              ({ scrap, unit }) => quantity(scrap, unit),
              NUMERIC
            ),
            col("status", "Durum", (row) => <Badge {...stateOf(row)} />),
            actions((row) => (
              <OperationButtons
                operation={operationOf(row)}
                quantity={null}
                steps={steps}
              />
            )),
          ]}
        />
      </ListPage>
      {steps.dialog}
    </>
  );
};

/** Atölye: the stations' work, what is at a firm, and the small lists the workshop uses. */
const WorkshopPage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const { has, print } = useEngine();
  const { current, frame, recount } = useListTabs({
    view: "workshop",
    title: "Atölye",
    tab,
    items: [
      { id: "queue", label: "İş sırası", rows: "workorders.queue" },
      { id: "running", label: "Çalışan operasyonlar" },
      ...(has("outsourcing")
        ? [
            {
              id: "outsource" as const,
              label: "Fason",
              record: "outsourcing.job",
            },
          ]
        : []),
      { id: "stations", label: "İş istasyonları", record: "bom.workcenter" },
      {
        id: "reasons",
        label: "Duruş ve fire nedenleri",
        record: "shopfloor.reason",
      },
    ],
  });
  const withCards: Frame = {
    ...frame,
    moreActions: [
      {
        id: "cards",
        label: "Atölye kartlarını yazdır",
        onSelect: () => print({ output: OUTPUT.commandCards, record: "all" }),
      },
    ],
  };
  switch (current) {
    case "queue":
      return <QueueBoard frame={withCards} />;
    case "running":
      return <RunningList frame={withCards} />;
    case "outsource":
      return (
        <RecordList
          frame={withCards}
          record="outsource_job"
          label="Fason işler"
          filters={filters}
          columns={[
            "vendor_name",
            "product_name",
            "operation_name",
            "sent_qty",
            "good_qty",
            "scrap_qty",
            "amount",
            "status",
            "expected_on",
            "sent_on",
            "returned_on",
            "order_code",
            "dispatch_no",
            "code",
          ]}
          placeholder="Fason no, firma, emir ya da irsaliye no"
          empty={{
            title: "Fasonda iş yok.",
            description:
              "Fasona, üretim emrinin Operasyonlar sekmesinden gönderilir.",
          }}
          onOpen={({ id }) => navigation.navigate({ view: "outsource", id })}
        />
      );
    case "stations":
      return (
        <SmallList
          frame={withCards}
          record="workcenter"
          addLabel="Yeni iş istasyonu"
          columns={[
            "code",
            "name",
            "hourly_rate",
            "is_outsource",
            "active",
            "waiting",
          ]}
          empty="Henüz iş istasyonu yok. Reçetenin operasyonları istasyonlarda çalışır."
          onChanged={recount}
        />
      );
    case "reasons":
      return (
        <SmallList
          frame={withCards}
          record="reason"
          addLabel="Yeni neden"
          columns={["name", "kind", "code", "planned"]}
          empty="Henüz neden yok."
          onChanged={recount}
        />
      );
  }
};

type JobDetail = {
  readonly order: string;
  readonly left: number;
  readonly returns: readonly {
    readonly id: string;
    readonly event: string;
    readonly quantity: number;
    readonly at: string;
    readonly reason: string | null;
    readonly justification: string;
    readonly isReversed: boolean;
  }[];
};

/** Fason iş: what is at the firm, what came back, and when the rest is due. */
const OutsourcePage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const tabs = useTab(tab);
  const navigation = useNavigation<Route>();
  const { call, print } = useEngine();
  const load = useRecord("outsource_job", id, () =>
    call<JobDetail>("outsourcing.detail", { job: id })
  );
  const steps = useSteps(load.reload);
  const back = {
    label: "Fason",
    onClick: () => navigation.navigate({ view: "workshop", tab: "outsource" }),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Fason iş", back, load })} />;
  const {
    detail: { left, order, returns },
    row,
  } = load.data;
  const code = row["code"] as string;
  const isLive = row["status"] !== "cancelled";
  const enterReturn = (): void =>
    steps.form({
      channel: "outsourcing.return",
      title: "Fason dönüşü",
      submitLabel: "Dönüşü kaydet",
      done: "Fason dönüşü yazıldı.",
      description: `Firmada ${quantity(left, row["unit"])} var.`,
      fields: {
        good: { kind: "number", label: "Sağlam", scale: "qty4", min: 0 },
        scrap: { kind: "number", label: "Fire", scale: "qty4", min: 0 },
        reason: {
          kind: "ref",
          label: "Fire nedeni",
          record: "reason",
          display: "name",
          table: "mfg_reason",
          filters: { kind: ["scrap"] },
          help: "Fire yazıldıysa seçin.",
        },
        on: { kind: "date", label: "Dönüş günü", required: true },
      },
      initial: { good: left, scrap: 0, on: today() },
      input: ({ good, scrap, ...values }) => ({
        ...values,
        job: id,
        good: good ?? 0,
        scrap: scrap ?? 0,
      }),
    });
  return (
    <>
      <RecordPage
        {...tabs}
        testId="outsource"
        title={`${code} · ${row["vendor_name"] as string}`}
        reference={code}
        status={statusOf(
          "outsource_job",
          OUTSOURCE_STATUS_OPTIONS,
          row["status"] as string
        )}
        meta={[
          row["order_code"],
          row["operation_name"],
          ...(row["is_late"] === true ? ["Gecikti"] : []),
        ].join(" · ")}
        back={back}
        {...(left > 0
          ? {
              nextStep: {
                label: "Dönüşü gir",
                isWrite: true,
                onClick: enterReturn,
              },
            }
          : {})}
        actions={[
          act(
            "print",
            "Fason sevk fişini yazdır",
            () => print({ output: OUTPUT.outsourceSlip, record: id }),
            { isWrite: false }
          ),
          ...(isLive
            ? [
                act("dispatch", "İrsaliye no yaz", () =>
                  askDispatchNo(
                    steps,
                    "outsourcing.setDispatchNo",
                    { job: id },
                    row["dispatch_no"]
                  )
                ),
              ]
            : []),
          ...(row["status"] === "sent"
            ? [
                act(
                  "cancel",
                  "İptal et",
                  () =>
                    steps.go({
                      channel: "outsourcing.cancel",
                      input: { job: id },
                      done: `${code} iptal edildi.`,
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
                record="outsource_job"
                row={row}
                fields={[
                  "vendor_name",
                  "order_code",
                  "operation_name",
                  "product_name",
                  "sent_qty",
                  "good_qty",
                  "scrap_qty",
                  "sent_on",
                  "expected_on",
                  "returned_on",
                  "unit_price",
                  "dispatch_no",
                  "note",
                ]}
                links={{
                  vendor_name: () =>
                    navigation.navigate({
                      view: "contact",
                      id: row["vendor"] as string,
                    }),
                  order_code: () =>
                    navigation.navigate({ view: "work-order", id: order }),
                }}
              />
            ),
          },
          {
            id: "returns",
            label: "Dönüşler",
            count: returns.length,
            frame: "cards",
            content: (
              <Lines<JobDetail["returns"][number]>
                title="Dönüşler"
                rows={returns}
                keyOf={(line) => line.id}
                empty="Henüz dönüş yok."
                columns={[
                  col("at", "Zaman", ({ at }) => instant(at), FIXED),
                  col("event", "Kayıt", ({ event, isReversed }) => (
                    <Badges
                      of={[
                        {
                          label: labelOf(OPERATION_EVENT_OPTIONS, event),
                          tone: event === "good" ? "success" : "danger",
                        },
                        isReversed && { label: "Geri alındı", tone: "neutral" },
                      ]}
                    />
                  )),
                  col(
                    "quantity",
                    "Miktar",
                    (line) => quantity(line.quantity, row["unit"]),
                    LOGGED
                  ),
                  col(
                    "reason",
                    "Neden",
                    ({ justification, reason }) =>
                      [reason, justification].filter(Boolean).join(" · ") ||
                      NONE
                  ),
                  actions(({ id: event, isReversed }) =>
                    isReversed ? null : (
                      <RowButton
                        onClick={() =>
                          steps.because({
                            channel: "shopfloor.event.reverse",
                            isOptional: true,
                            title: "Dönüşü geri al",
                            submitLabel: "Kaydı geri al",
                            done: "Dönüş geri alındı.",
                            input: (reason) => ({ event, reason }),
                          })
                        }
                      >
                        Kaydı geri al
                      </RowButton>
                    )
                  ),
                ]}
              />
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export { OutsourcePage, WorkshopPage };
