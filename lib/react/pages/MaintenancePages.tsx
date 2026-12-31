import { today } from "@handijitcom/date";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  RecordPage,
  useNavigation,
  useTabState,
} from "@handijitcom/app-kit/react";
import {
  EQUIPMENT_STATE_OPTIONS,
  labelOf,
  OUTPUT,
  PLAN_INTERVAL_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { formatNumber } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import {
  Badge,
  Badges,
  day,
  Facts,
  instant,
  loadingRecord,
  NONE,
  statusOf,
} from "../kit";
import type { Row } from "../kit";
import { useCells } from "../cells";
import { RecordList, useRows } from "../list";
import type { Frame } from "../list";
import {
  act,
  actions,
  col,
  FIXED,
  Lines,
  LineTable,
  Link,
  LOGGED,
  moreOf,
  NUMERIC,
  RowButton,
  useListTabs,
  useTab,
} from "../parts";
import { PapersCard } from "../papers";
import type { Route } from "../routes";
import { RowsTable, useOpenLines } from "../rows-table";
import type { Line } from "../rows-table";
import { useRecord, useSteps } from "../steps";
import type { Steps } from "../steps";

/** Arıza bildir: what broke and where; its station warns at once. */
const reportBreakdown = (
  steps: Steps,
  onSaved?: () => void,
  equipment?: string
): void =>
  steps.record({
    record: "breakdown",
    title: "Arıza bildir",
    submitLabel: "Bildir",
    initial: equipment === undefined ? {} : { equipment },
    ...(onSaved === undefined ? {} : { onSaved }),
  });

const fixBreakdown = (steps: Steps, breakdown: string): void =>
  steps.form({
    channel: "equipment.breakdown.fix",
    title: "Arıza giderildi",
    submitLabel: "Kaydet",
    done: "Arıza kapatıldı.",
    canUndo: true,
    fields: {
      work: {
        kind: "text",
        label: "Yapılan iş",
        required: true,
        multiline: true,
        maxLength: 1_000,
      },
      by: { kind: "text", label: "Yapan", maxLength: 100 },
      at: {
        kind: "instant",
        label: "Ne zaman",
        help: "Boş bırakılırsa şimdi.",
      },
    },
    input: ({ at, by, work }) => ({
      breakdown,
      work,
      by: by ?? "",
      ...(at === null ? {} : { at }),
    }),
  });

/** Bakım yapıldı: the plan's next day and count start again from here. */
const completeMaintenance = (
  steps: Steps,
  {
    id,
    meter,
    name,
  }: {
    readonly id: string;
    readonly name: string;
    readonly meter: number;
  }
): void =>
  steps.form({
    channel: "equipment.maintenance.complete",
    title: `${name}: bakım yapıldı`,
    submitLabel: "Kaydet",
    done: "Bakım yazıldı.",
    fields: {
      work: {
        kind: "text",
        label: "Yapılan iş",
        required: true,
        multiline: true,
        maxLength: 1_000,
      },
      doneOn: { kind: "date", label: "Yapıldığı gün", required: true },
      meter: { kind: "integer", label: "Sayaç", min: 0, max: 1_000_000_000 },
      by: { kind: "text", label: "Yapan", maxLength: 100 },
    },
    initial: { doneOn: today(), meter },
    input: ({ by, ...values }) => ({ ...values, plan: id, by: by ?? "" }),
  });

type Due = {
  readonly plan: string;
  readonly name: string;
  readonly equipment: string;
  readonly equipmentName: string;
  readonly workcenterName: string | null;
  readonly meter: number;
  readonly nextOn: string | null;
  readonly nextMeter: number | null;
  readonly status: string;
};
const PLAN_STATUS: Readonly<
  Record<
    string,
    { readonly label: string; readonly tone: "danger" | "success" | "warning" }
  >
> = {
  ok: { label: "Zamanı var", tone: "success" },
  upcoming: { label: "Yaklaşıyor", tone: "warning" },
  due: { label: "Zamanı geldi", tone: "danger" },
};
const planStatus = (status: string): ReactElement => (
  <Badge
    {...(PLAN_STATUS[status] ??
      (PLAN_STATUS["due"] as (typeof PLAN_STATUS)[string]))}
  />
);
/** "12.05.2026 · 40.000 sayaçta". */
const nextOf = ({
  nextMeter,
  nextOn,
}: Pick<Due, "nextMeter" | "nextOn">): string =>
  [
    ...(nextOn === null ? [] : [day(nextOn)]),
    ...(nextMeter === null ? [] : [`${formatNumber(nextMeter)} sayaçta`]),
  ].join(" · ") || NONE;

const DueList = ({
  frame,
  recount,
}: {
  readonly frame: Frame;
  readonly recount: () => void;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const [search, setSearch] = useTabState("search", "");
  const load = useLoad(() => call<readonly Due[]>("equipment.due"), []);
  const steps = useSteps(() => {
    load.reload();
    recount();
  });
  const wanted = search.trim().toLocaleLowerCase("tr-TR");
  const rows = (load.data ?? []).filter(({ equipmentName, name }) =>
    `${equipmentName} ${name}`.toLocaleLowerCase("tr-TR").includes(wanted)
  );
  return (
    <>
      <ListPage
        {...frame}
        primaryAction={{
          label: "Arıza bildir",
          isNew: true,
          isWrite: true,
          onClick: () => reportBreakdown(steps),
        }}
        search={{
          value: search,
          onChange: setSearch,
          placeholder: "Makine ya da bakım",
        }}
        isLoading={load.isLoading && load.data === null}
        error={load.error}
        onRetry={load.reload}
        isEmpty={rows.length === 0}
        isFiltered={search !== ""}
        onClearFilter={() => setSearch("")}
        empty={{
          title: "Yaklaşan bakım yok.",
          description:
            "Bakım planları makinenin ya da kalıbın kaydında yazılır.",
        }}
      >
        <LineTable<Due>
          title="Yaklaşan bakım"
          rows={rows}
          keyOf={({ plan }) => plan}
          empty="Yaklaşan bakım yok."
          onOpen={({ equipment }) =>
            navigation.navigate({ view: "equipment", id: equipment })
          }
          columns={[
            col(
              "equipment",
              "Makine ya da kalıp",
              (due) => (
                <Link
                  view="equipment"
                  id={due.equipment}
                  text={due.equipmentName}
                />
              ),
              FIXED
            ),
            col("name", "Bakım", ({ name }) => name, FIXED),
            col(
              "station",
              "İstasyon",
              ({ workcenterName }) => workcenterName ?? NONE
            ),
            col("meter", "Sayaç", ({ meter }) => formatNumber(meter), NUMERIC),
            col("next", "Sıradaki", nextOf),
            col("status", "Durum", ({ status }) => planStatus(status), FIXED),
            actions(({ equipmentName, meter, plan }) => (
              <RowButton
                aria-label={`Bakım yapıldı: ${equipmentName}`}
                onClick={() =>
                  completeMaintenance(steps, {
                    id: plan,
                    name: equipmentName,
                    meter,
                  })
                }
              >
                Bakım yapıldı
              </RowButton>
            )),
          ]}
        />
      </ListPage>
      {steps.dialog}
    </>
  );
};

/** Whether a fault is put right, and in how long. */
const FIXED_COLUMN = {
  key: "fixed_at",
  label: "Durum",
  isAlwaysVisible: true,
  render: ({ is_open: isOpen, minutes }: Row) => (
    <Badges
      of={[
        isOpen === true
          ? { label: "Açık", tone: "danger" }
          : { label: "Giderildi", tone: "success" },
        isOpen !== true && {
          label: `${formatNumber(minutes as number)} dakika`,
          tone: "neutral",
        },
      ]}
    />
  ),
} as const;

/** Bakım: the service that is near, what broke, and the machines and moulds. */
const MaintenancePage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const { current, frame, recount } = useListTabs({
    view: "maintenance",
    title: "Bakım",
    tab,
    items: [
      { id: "due", label: "Yaklaşan bakım", rows: "equipment.due" },
      {
        id: "breakdowns",
        label: "Arızalar",
        record: "equipment.breakdown",
        filters: { open: true },
      },
      {
        id: "equipment",
        label: "Makineler ve kalıplar",
        record: "equipment.equipment",
      },
    ],
  });
  const steps = useSteps(recount);
  switch (current) {
    case "due":
      return <DueList frame={frame} recount={recount} />;
    case "breakdowns":
      return (
        <BreakdownList
          frame={frame}
          recount={recount}
          filters={filters ?? { open: true }}
        />
      );
    case "equipment":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="equipment"
          label="Makineler ve kalıplar"
          filters={filters}
          columns={[
            "name",
            "state",
            "kind",
            "workcenter_name",
            "next_on",
            "meter",
            "code",
          ]}
          placeholder="Makine ya da kalıp"
          empty={{
            title: "Makine ya da kalıp yok.",
            description: "Ekleyin, bakım planını yazın; günü gelince görünür.",
          }}
          add={{
            label: "Yeni makine ya da kalıp",
            isWrite: true,
            onClick: () =>
              steps.record({
                record: "equipment",
                title: "Yeni makine ya da kalıp",
                size: "document",
                onSaved: ({ id }) =>
                  navigation.navigate({ view: "equipment", id }),
              }),
          }}
          onOpen={({ id }) => navigation.navigate({ view: "equipment", id })}
        >
          {() => steps.dialog}
        </RecordList>
      );
  }
};

const BreakdownList = ({
  filters,
  frame,
  recount,
}: {
  readonly frame: Frame;
  readonly recount: () => void;
  readonly filters: Readonly<Record<string, unknown>> | undefined;
}): ReactElement => {
  const navigation = useNavigation<Route>();
  const [round, setRound] = useState(0);
  const steps = useSteps(() => {
    recount();
    setRound((before) => before + 1);
  });
  return (
    <RecordList
      key={round}
      frame={frame}
      record="breakdown"
      label="Arızalar"
      filters={filters}
      columns={[
        "equipment_name",
        "description",
        FIXED_COLUMN,
        "work_done",
        "fixed_by",
        "workcenter_name",
        "reported_at",
        "reported_by",
        "fixed_at",
        "code",
      ]}
      placeholder="Makine ya da ne olduğu"
      empty={{ title: "Arıza yok." }}
      isAddElsewhere
      add={{
        label: "Arıza bildir",
        isNew: true,
        isWrite: true,
        onClick: () => reportBreakdown(steps),
      }}
      actionAt={3}
      rowAction={({ equipment_name: name, id, is_open: isOpen }) =>
        isOpen === true ? (
          <RowButton
            aria-label={`Giderildi: ${name as string}`}
            onClick={() => fixBreakdown(steps, id)}
          >
            Giderildi
          </RowButton>
        ) : null
      }
      onOpen={({ equipment }) =>
        navigation.navigate({
          view: "equipment",
          id: equipment as string,
          tab: "breakdowns",
        })
      }
    >
      {() => steps.dialog}
    </RecordList>
  );
};

type Plan = {
  readonly id: string;
  readonly name: string;
  readonly interval: { readonly unit: string; readonly every: number } | null;
  readonly meterEvery: number | null;
  readonly lastOn: string | null;
  readonly lastMeter: number | null;
  readonly nextOn: string | null;
  readonly nextMeter: number | null;
  readonly status: string;
};
type Done = {
  readonly id: string;
  readonly name: string;
  readonly on: string;
  readonly meter: number | null;
  readonly note: string;
  readonly isCancelled: boolean;
};
const numberOf = (value: unknown): string =>
  typeof value === "number" ? formatNumber(value) : NONE;

/** The faults of one machine. */
const Breakdowns = ({
  id,
  steps,
}: {
  readonly id: string;
  readonly steps: Steps;
}): ReactElement => {
  const list = useRows("equipment.breakdown", { filters: { equipment: [id] } });
  const cellOf = useCells("breakdown", { onChanged: list.reload });
  return (
    <Lines<Row>
      title="Arızalar"
      rows={list.rows}
      keyOf={(row) => row.id}
      empty="Arıza yazılmamış."
      footer={moreOf(list)}
      columns={[
        col("code", "No", (row: Row) => row["code"] as string, FIXED),
        col(
          "description",
          "Ne oldu",
          (row: Row) => row["description"] as string
        ),
        col("reported_at", "Ne zaman", (row: Row) =>
          instant(row["reported_at"])
        ),
        col(
          "work",
          "Yapılan iş",
          (row: Row) =>
            [row["work_done"], row["fixed_by"]].filter(Boolean).join(" · ") ||
            NONE
        ),
        FIXED_COLUMN,
        actions((row: Row) =>
          row["is_open"] === true ? (
            <RowButton onClick={() => fixBreakdown(steps, row.id)}>
              Giderildi
            </RowButton>
          ) : null
        ),
      ].map(cellOf)}
    />
  );
};

/** Makine ya da kalıp: where it stands, its service, its faults and its papers. */
const EquipmentPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const { call, has, print } = useEngine();
  const [round, setRound] = useState(0);
  const open = useOpenLines();
  const tabs = useTab(tab, open.keep);
  const load = useRecord("equipment", id, () =>
    call<{
      readonly plans: readonly Plan[];
      readonly completions: readonly Done[];
    }>("equipment.detail", { equipment: id })
  );
  const steps = useSteps(() => {
    load.reload();
    setRound((before) => before + 1);
  });
  const list: Route = { view: "maintenance", tab: "equipment" };
  const back = {
    label: "Makineler ve kalıplar",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return (
      <RecordPage
        {...loadingRecord({ title: "Makine ya da kalıp", back, load })}
      />
    );
  const {
    detail: { completions, plans },
    row,
  } = load.data;
  const code = row["code"] as string;
  const name = row["name"] as string;
  const meter = row["meter"] as number;
  const isMould = row["kind"] === "mould";
  const isFaulty = row["state"] === "faulty";
  const due = plans.find(({ status }) => status !== "ok");
  const complete = (plan: Plan): void =>
    completeMaintenance(steps, {
      id: plan.id,
      name: `${name}, ${plan.name}`,
      meter,
    });
  /** What is known of a line's plan: names are unique on a machine; a line just typed has none yet. */
  const planOf = (line: Line): Plan | undefined =>
    plans.find((plan) => plan.name === line["name"]);
  return (
    <>
      <RecordPage
        testId="equipment"
        title={`${code} · ${name}`}
        reference={code}
        status={statusOf(
          "equipment",
          EQUIPMENT_STATE_OPTIONS,
          row["state"] as string
        )}
        meta={(row["workcenter_name"] ?? "Rafta") as string}
        back={back}
        {...(due === undefined || isFaulty
          ? {}
          : {
              nextStep: {
                label: "Bakım yapıldı",
                isWrite: true,
                onClick: () => complete(due),
              },
            })}
        secondaryActions={[
          act("breakdown", "Arıza bildir", () =>
            reportBreakdown(steps, undefined, id)
          ),
        ]}
        actions={[
          act("edit", "Düzenle", () =>
            steps.record({
              record: "equipment",
              title: `${code} düzenle`,
              size: "document",
              row,
            })
          ),
          ...(isMould
            ? [
                act("move", "Tak ya da rafa al", () =>
                  steps.form({
                    channel: "equipment.move",
                    title: "Kalıp nerede",
                    submitLabel: "Kaydet",
                    done: "Kalıbın yeri değişti.",
                    canUndo: true,
                    fields: {
                      workcenter: {
                        kind: "ref",
                        label: "Takılı olduğu istasyon",
                        record: "workcenter",
                        display: "name",
                        table: "mfg_workcenter",
                        filters: { active: true },
                        help: "Rafa alıyorsanız boş bırakın.",
                      },
                    },
                    initial: { workcenter: row["workcenter"] },
                    input: ({ workcenter }) => ({ equipment: id, workcenter }),
                  })
                ),
              ]
            : []),
          act(
            "print",
            "Makine kartını yazdır",
            () => print({ output: OUTPUT.equipmentCard, record: id }),
            { isWrite: false }
          ),
          act(
            "remove",
            "Sil",
            () =>
              steps.go({
                channel: "equipment.equipment:remove",
                input: { id, version: row.version },
                done: `${name} silindi.`,
                undoneTo: { view: "equipment", id },
                then: () => navigation.replace(list),
              }),
            { isDanger: true }
          ),
        ]}
        {...tabs}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            content: (
              <Facts
                record="equipment"
                row={row}
                fields={[
                  "kind",
                  "workcenter_name",
                  "meter",
                  ...(isMould ? ["cavities"] : []),
                  "in_service_on",
                  "next_on",
                  "next_meter",
                  "note",
                ]}
              />
            ),
          },
          {
            id: "plans",
            label: "Bakım planları",
            count: plans.length,
            frame: "cards",
            content: (
              <RowsTable
                open={open.lines}
                record="equipment"
                row={row}
                field="plans"
                title="Bakım planları"
                empty="Bakım planı yok. Bakım planı ekle ile başlayın."
                add="Bakım planı ekle"
                blank={{
                  name: null,
                  interval: null,
                  interval_unit: "day",
                  meter_every: null,
                  start_on: null,
                  start_meter: null,
                  reminder_days: null,
                }}
                missing={(line) =>
                  line["name"] === null || line["name"] === ""
                    ? "Bakımın adını yazın."
                    : line["interval"] === null && line["meter_every"] === null
                      ? "Aralığı ya da sayaç aralığını yazın."
                      : null
                }
                nameOf={() => undefined}
                onChanged={load.reload}
                rowActions={(line) => {
                  const plan = planOf(line);
                  return plan === undefined ? null : (
                    <RowButton onClick={() => complete(plan)}>
                      Bakım yapıldı
                    </RowButton>
                  );
                }}
                columns={[
                  col(
                    "name",
                    "Bakım",
                    (line) => (line["name"] ?? NONE) as string,
                    FIXED
                  ),
                  col(
                    "interval",
                    "Aralık",
                    (line) => numberOf(line["interval"]),
                    { isNumeric: true }
                  ),
                  col("interval_unit", "Gün ya da ay", (line) =>
                    line["interval_unit"] === null
                      ? NONE
                      : labelOf(
                          PLAN_INTERVAL_OPTIONS,
                          line["interval_unit"] as string
                        )
                  ),
                  col(
                    "meter_every",
                    "Sayaç aralığı",
                    (line) => numberOf(line["meter_every"]),
                    { isNumeric: true }
                  ),
                  col(
                    "reminder_days",
                    "Kaç gün önce uyarılsın",
                    (line) => numberOf(line["reminder_days"]),
                    { isNumeric: true }
                  ),
                  col(
                    "last",
                    "Son yapılan",
                    (line) => day(planOf(line)?.lastOn ?? null),
                    { readOnly: "log" }
                  ),
                  col(
                    "next",
                    "Sıradaki",
                    (line) => {
                      const plan = planOf(line);
                      return plan === undefined ? NONE : nextOf(plan);
                    },
                    { readOnly: "computed" }
                  ),
                  col(
                    "status",
                    "Durum",
                    (line) => {
                      const plan = planOf(line);
                      return plan === undefined
                        ? NONE
                        : planStatus(plan.status);
                    },
                    { readOnly: "computed", ...FIXED }
                  ),
                ]}
              />
            ),
          },
          {
            id: "completions",
            label: "Yapılan bakımlar",
            count: completions.length,
            frame: "cards",
            content: (
              <Lines<Done>
                title="Yapılan bakımlar"
                rows={completions}
                keyOf={(done) => done.id}
                empty="Henüz bakım yazılmadı."
                columns={[
                  col("on", "Gün", ({ on }) => day(on), FIXED),
                  col("name", "Bakım", (done) => done.name, FIXED),
                  col(
                    "meter",
                    "Sayaç",
                    (done) =>
                      done.meter === null ? NONE : formatNumber(done.meter),
                    LOGGED
                  ),
                  col("note", "Yapılan iş", ({ note }) => note || NONE),
                  col("status", "Durum", ({ isCancelled }) =>
                    isCancelled ? (
                      <Badge label="İptal" tone="neutral" />
                    ) : (
                      <Badge label="Yapıldı" tone="success" />
                    )
                  ),
                  actions(({ id: completion, isCancelled }) =>
                    isCancelled ? null : (
                      <RowButton
                        onClick={() =>
                          steps.because({
                            channel: "equipment.maintenance.cancel",
                            isOptional: true,
                            title: "Bakım kaydını iptal et",
                            submitLabel: "İptal et",
                            done: "Bakım kaydı iptal edildi.",
                            input: (reason) => ({ completion, reason }),
                          })
                        }
                      >
                        İptal et
                      </RowButton>
                    )
                  ),
                ]}
              />
            ),
          },
          {
            id: "breakdowns",
            label: "Arızalar",
            frame: "cards",
            content: <Breakdowns key={round} id={id} steps={steps} />,
          },
          ...(has("attachments")
            ? [
                {
                  id: "papers",
                  label: "Ekler",
                  frame: "cards" as const,
                  content: (
                    <PapersCard
                      of="equipment"
                      id={id}
                      title="Kılavuz, sözleşme ve fotoğraflar"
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

export { EquipmentPage, MaintenancePage };
