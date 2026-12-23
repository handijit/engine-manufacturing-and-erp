import { today } from "@handijitcom/date";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ListPage,
  RecordPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import {
  EQUIPMENT_STATE_OPTIONS,
  OUTPUT,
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
import { RecordList, useRows } from "../list";
import type { Frame } from "../list";
import {
  act,
  actions,
  col,
  FIXED,
  Lines,
  LineTable,
  moreOf,
  NUMERIC,
  RowButton,
  useListTabs,
  useTab,
} from "../parts";
import { PapersCard } from "../papers";
import type { Route } from "../routes";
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
  const [search, setSearch] = useState("");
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
              (due) => due.equipmentName,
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
            "code",
            "name",
            "kind",
            "workcenter_name",
            "meter",
            "next_on",
            "state",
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
        "code",
        "equipment_name",
        "workcenter_name",
        "description",
        "reported_at",
        FIXED_COLUMN,
      ]}
      placeholder="Makine ya da ne olduğu"
      empty={{ title: "Arıza yok." }}
      isAddElsewhere
      add={{
        label: "Arıza bildir",
        isWrite: true,
        onClick: () => reportBreakdown(steps),
      }}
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
const everyOf = ({ interval, meterEvery }: Plan): string =>
  [
    ...(interval === null
      ? []
      : [
          `${String(interval.every)} ${interval.unit === "month" ? "ayda" : "günde"} bir`,
        ]),
    ...(meterEvery === null ? [] : [`${formatNumber(meterEvery)} sayaçta bir`]),
  ].join(" ya da ");

/** The faults of one machine. */
const Breakdowns = ({
  id,
  steps,
}: {
  readonly id: string;
  readonly steps: Steps;
}): ReactElement => {
  const list = useRows("equipment.breakdown", { filters: { equipment: [id] } });
  return (
    <Lines<Row>
      title="Arızalar"
      rows={list.rows}
      keyOf={(row) => row.id}
      empty="Arıza yazılmamış."
      footer={moreOf(list)}
      columns={[
        col("code", "No", (row) => row["code"] as string, FIXED),
        col("description", "Ne oldu", (row) => row["description"] as string),
        col("at", "Ne zaman", (row) => instant(row["reported_at"])),
        col(
          "work",
          "Yapılan iş",
          (row) =>
            [row["work_done"], row["fixed_by"]].filter(Boolean).join(" · ") ||
            NONE
        ),
        FIXED_COLUMN,
        actions((row) =>
          row["is_open"] === true ? (
            <RowButton onClick={() => fixBreakdown(steps, row.id)}>
              Giderildi
            </RowButton>
          ) : null
        ),
      ]}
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
  const tabs = useTab(tab);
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
  const back = {
    label: "Makineler ve kalıplar",
    onClick: () =>
      navigation.navigate({ view: "maintenance", tab: "equipment" }),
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
            () => void print({ output: OUTPUT.equipmentCard, record: id }),
            { isWrite: false }
          ),
          act(
            "remove",
            "Sil",
            () =>
              void steps.go({
                channel: "equipment.equipment:remove",
                input: { id, version: row.version },
                done: `${name} silindi.`,
                canUndo: true,
                then: back.onClick,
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
              <Lines<Plan>
                title="Bakım planları"
                rows={plans}
                keyOf={(plan) => plan.id}
                empty="Bakım planı yok. Düzenle ile ekleyin."
                columns={[
                  col("name", "Bakım", (plan) => plan.name, FIXED),
                  col("every", "Aralık", everyOf),
                  col("last", "Son yapılan", ({ lastOn }) => day(lastOn)),
                  col("next", "Sıradaki", nextOf),
                  col(
                    "status",
                    "Durum",
                    ({ status }) => planStatus(status),
                    FIXED
                  ),
                  actions((plan) => (
                    <RowButton onClick={() => complete(plan)}>
                      Bakım yapıldı
                    </RowButton>
                  )),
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
                    NUMERIC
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
