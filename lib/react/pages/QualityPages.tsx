import { today } from "@handijitcom/date";
import { parseQuantity } from "@handijitcom/app-kit";
import { useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  EditableGrid,
  RecordPage,
  useNavigation,
  useUnsavedWork,
} from "@handijitcom/app-kit/react";
import type { GridColumn } from "@handijitcom/app-kit/react";
import {
  ACTION_STATUS_OPTIONS,
  INSPECTION_RESULT_OPTIONS,
  LOT_STATE_OPTIONS,
  NONCONFORMITY_DECISION_OPTIONS,
  NONCONFORMITY_STATUS_OPTIONS,
  measureText,
  OUTPUT,
} from "@handijitcom/engine-manufacturing-and-erp";
import { FormGrid, toast } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";
import { useState } from "react";

import { useFields } from "../form";
import {
  day,
  Facts,
  instant,
  loadingRecord,
  NONE,
  quantity,
  statusOf,
  useRun,
} from "../kit";
import type { Row } from "../kit";
import { RecordList } from "../list";
import { act, Related, useListTabs, useTab } from "../parts";
import { PapersCard } from "../papers";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";
import type { Steps } from "../steps";

/** Kontrol başlat: a control nobody opened by itself, of a plan and a lot. */
const startInspection = (steps: Steps, then: (id: string) => void): void =>
  steps.form({
    channel: "quality.inspection.start",
    title: "Kontrol başlat",
    submitLabel: "Başlat",
    done: "Kontrol açıldı.",
    canUndo: true,
    fields: {
      plan: {
        kind: "ref",
        label: "Kontrol planı",
        record: "control_plan",
        display: "name",
        table: "mfg_control_plan",
        required: true,
        filters: { active: true },
      },
      lot: {
        kind: "ref",
        label: "Lot",
        record: "lot",
        display: "lot_no",
        table: "stock_lot",
      },
    },
    then: ({ id }: Row) => then(id),
  });

/** Uygunsuzluk aç: goods that are not right, seen outside a control. */
const openNonconformity = (
  steps: Steps,
  then: (id: string) => void,
  initial: Readonly<Record<string, unknown>> = {}
): void =>
  steps.record({
    record: "nonconformity",
    title: "Uygunsuzluk aç",
    initial,
    onSaved: ({ id }) => then(id),
  });

const newAction = (
  steps: Steps,
  then: (id: string) => void,
  initial: Readonly<Record<string, unknown>> = {}
): void =>
  steps.record({
    record: "corrective_action",
    title: "Düzeltici faaliyet aç",
    initial,
    onSaved: ({ id }) => then(id),
  });

/** Kalite: the controls that wait, what they said, what was not right and what was done. */
const QualityPage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const steps = useSteps(() => undefined);
  const { current, frame } = useListTabs({
    view: "quality",
    title: "Kalite",
    tab,
    items: [
      {
        id: "pending",
        label: "Bekleyen kontroller",
        record: "quality.inspection",
        filters: { result: ["pending"] },
      },
      { id: "inspections", label: "Kontroller", record: "quality.inspection" },
      {
        id: "nonconformities",
        label: "Uygunsuzluklar",
        record: "quality.nonconformity",
      },
      {
        id: "actions",
        label: "Düzeltici faaliyetler",
        record: "quality.action",
      },
      { id: "plans", label: "Kontrol planları", record: "quality.plan" },
    ],
  });
  switch (current) {
    case "pending":
    case "inspections":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="inspection"
          label={current === "pending" ? "Bekleyen kontroller" : "Kontroller"}
          fixed={current === "pending" ? { result: ["pending"] } : {}}
          filters={filters}
          columns={[
            "product_name",
            "lot_no",
            "result",
            "stage",
            "paper",
            "opened_at",
            "completed_at",
            "inspector_name",
            "code",
          ]}
          placeholder="Kontrol no, ürün ya da lot"
          empty={{
            title:
              current === "pending"
                ? "Bekleyen kontrol yok."
                : "Henüz kontrol yok.",
            description:
              "Kontrol planı olan ürün gelince ya da üretilince kontrol kendiliğinden açılır.",
          }}
          isAddElsewhere
          add={{
            label: "Kontrol başlat",
            isNew: true,
            isWrite: true,
            onClick: () =>
              startInspection(steps, (id) =>
                navigation.navigate({ view: "inspection", id })
              ),
          }}
          onOpen={({ id }) => navigation.navigate({ view: "inspection", id })}
        >
          {() => steps.dialog}
        </RecordList>
      );
    case "nonconformities":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="nonconformity"
          label="Uygunsuzluklar"
          filters={filters}
          columns={[
            "product_name",
            {
              key: "quantity",
              label: "Miktar",
              isNumeric: true,
              render: ({ quantity: amount, unit }: Row) =>
                quantity(amount as number, unit),
            },
            "description",
            "decision",
            "status",
            "contact_name",
            "origin",
            "lot_no",
            "work_order",
            "opened_at",
            "code",
          ]}
          placeholder="No, ürün, lot ya da açıklama"
          empty={{
            title: "Uygunsuzluk yok.",
            description: "Kontrolden kalan ürün buraya kendiliğinden düşer.",
          }}
          isAddElsewhere
          add={{
            label: "Uygunsuzluk aç",
            isNew: true,
            isWrite: true,
            onClick: () =>
              openNonconformity(steps, (id) =>
                navigation.navigate({ view: "nonconformity", id })
              ),
          }}
          onOpen={({ id }) =>
            navigation.navigate({ view: "nonconformity", id })
          }
        >
          {() => steps.dialog}
        </RecordList>
      );
    case "actions":
      return (
        <RecordList
          key={current}
          frame={frame}
          record="corrective_action"
          label="Düzeltici faaliyetler"
          filters={filters}
          columns={[
            "subject",
            "owner_name",
            "status",
            "due_on",
            "nonconformity_code",
            "cause",
            "done_on",
            "code",
          ]}
          placeholder="No ya da konu"
          empty={{
            title: "Düzeltici faaliyet yok.",
            description:
              "Aynı hata yinelenmesin diye nedeni ve yapılacak iş burada izlenir.",
          }}
          add={{
            label: "Düzeltici faaliyet aç",
            isNew: true,
            isWrite: true,
            onClick: () =>
              newAction(steps, (id) =>
                navigation.navigate({ view: "action", id })
              ),
          }}
          onOpen={({ id }) => navigation.navigate({ view: "action", id })}
        >
          {() => steps.dialog}
        </RecordList>
      );
    case "plans":
      return (
        <PlanList key={current} frame={frame} steps={steps} filters={filters} />
      );
  }
};

/** Kontrol planları: opened and changed in the plan's own form. */
const PlanList = ({
  filters,
  frame,
  steps,
}: {
  readonly frame: Parameters<typeof RecordList>[0]["frame"];
  readonly filters: Readonly<Record<string, unknown>> | undefined;
  readonly steps: Steps;
}): ReactElement => {
  const { call } = useEngine();
  const open = (row: Row | null, reload: () => void): void =>
    steps.record({
      record: "control_plan",
      title: row === null ? "Yeni kontrol planı" : "Kontrol planını düzenle",
      size: "document",
      row,
      onSaved: reload,
    });
  const [round, setRound] = useState(0);
  return (
    <RecordList
      key={round}
      frame={frame}
      record="control_plan"
      label="Kontrol planları"
      filters={filters}
      columns={[
        "code",
        "name",
        "product_name",
        "stage",
        "point_count",
        "active",
      ]}
      placeholder="Plan ya da ürün"
      empty={{
        title: "Kontrol planı yok.",
        description:
          "Planı olan ürünün lotu, kontrolden geçene kadar karantinada bekler.",
      }}
      add={{
        label: "Yeni kontrol planı",
        isWrite: true,
        onClick: () => open(null, () => setRound((before) => before + 1)),
      }}
      onOpen={({ id }, reload) =>
        // The list has no points; the form needs the whole plan.
        call<Row>("quality.plan:get", id).then((row) => open(row, reload))
      }
    >
      {() => steps.dialog}
    </RecordList>
  );
};

/** One reading of a control. */
type Reading = {
  readonly point: number;
  readonly sample: number;
  readonly name: string;
  readonly kind: "attribute" | "measure";
  readonly unit: string;
  readonly lower: number | null;
  readonly upper: number | null;
  readonly value: number | null;
  readonly ok: boolean | null;
};
type Point = Omit<Reading, "ok" | "sample" | "value"> & {
  readonly key: string;
};
const keyOf = (point: number, sample: number): string =>
  `${String(point)}:${String(sample)}`;

const limitsOf = ({ kind, lower, unit, upper }: Point): string =>
  kind === "attribute"
    ? "Uygun / uygun değil"
    : lower === null
      ? `En çok ${quantity(upper as number, unit)}`
      : upper === null
        ? `En az ${quantity(lower, unit)}`
        : `${quantity(lower)} – ${quantity(upper, unit)}`;
const isIn = ({ lower, upper }: Point, value: number): boolean =>
  (lower === null || value >= lower) && (upper === null || value <= upper);

const YES = new Set(["1", "e", "evet", "u", "uygun", "+"]);
const NO = new Set(["0", "h", "hayır", "d", "değil", "uygun değil", "-"]);

/** The points of a control by its samples; a value out of its limits is red as it is typed. */
const ReadingsGrid = ({
  isReadOnly,
  onType,
  readings,
  typed,
}: {
  readonly readings: readonly Reading[];
  readonly typed: Readonly<Record<string, boolean | number | null>>;
  readonly onType: (key: string, value: boolean | number | null) => void;
  readonly isReadOnly: boolean;
}): ReactElement => {
  const points = [
    ...new Map(
      readings.map((reading) => [
        reading.point,
        { ...reading, key: String(reading.point) } as Point,
      ])
    ).values(),
  ];
  const samples = [...new Set(readings.map(({ sample }) => sample))];
  const valueOf = (point: Point, sample: number): boolean | number | null => {
    const key = keyOf(point.point, sample);
    if (key in typed) return typed[key] as boolean | number | null;
    const stored = readings.find(
      (each) => each.point === point.point && each.sample === sample
    );
    return point.kind === "attribute"
      ? (stored?.ok ?? null)
      : (stored?.value ?? null);
  };
  const texts = new Map(
    points.map((point) => [
      point.point,
      measureText([
        point.lower,
        point.upper,
        ...samples.map((sample) => {
          const value = valueOf(point, sample);
          return typeof value === "number" ? value : null;
        }),
      ]),
    ])
  );
  const columns: GridColumn<Point>[] = [
    {
      key: "name",
      label: "Özellik",
      width: "minmax(140px, 1fr)",
      isRowHeader: true,
      render: ({ name }) => name,
    },
    {
      key: "limits",
      label: "Olması gereken",
      width: "minmax(140px, 1fr)",
      render: limitsOf,
    },
    ...samples.map((sample): GridColumn<Point> => ({
      key: String(sample),
      label: `Numune ${String(sample)}`,
      width: "minmax(104px, 160px)",
      align: "end",
      render: (point) => {
        const value = valueOf(point, sample);
        if (value === null) return NONE;
        const isGood = typeof value === "boolean" ? value : isIn(point, value);
        const text =
          typeof value === "boolean"
            ? value
              ? "Uygun"
              : "Uygun değil"
            : texts.get(point.point)?.(value);
        return isGood ? text : <strong className="mfg-out">{text}</strong>;
      },
      edit: {
        text: (point) => {
          const value = valueOf(point, sample);
          return value === null
            ? ""
            : typeof value === "boolean"
              ? value
                ? "Uygun"
                : "Uygun değil"
              : quantity(value);
        },
        parse: (text, point) => {
          const said = text.trim().toLocaleLowerCase("tr-TR");
          if (said === "") return { value: null };
          if (point.kind === "attribute")
            return YES.has(said)
              ? { value: true }
              : NO.has(said)
                ? { value: false }
                : { error: "Uygunsa U, değilse D yazın." };
          const value = parseQuantity(text);
          return value === null
            ? { error: "Ölçüyü sayı olarak yazın." }
            : { value };
        },
      },
    })),
  ];
  return (
    <EditableGrid<Point>
      label="Ölçümler"
      columns={columns}
      rows={points}
      rowKey={({ key }) => key}
      enterMoves="right"
      isReadOnly={isReadOnly}
      onChange={(changes) => {
        for (const { columnKey, row, value } of changes)
          onType(
            keyOf(row.point, Number(columnKey)),
            value as boolean | number | null
          );
      }}
    />
  );
};

/** The page of what an inspection was opened for: goods received, a work order, a rework. */
const paperOf = (row: Row): Route =>
  row["receipt"] !== null
    ? { view: "receipt", id: row["receipt"] as string }
    : row["order"] !== null
      ? { view: "work-order", id: row["order"] as string }
      : { view: "nonconformity", id: row["nonconformity"] as string };

/** Kontrol: its readings; the program says whether the goods pass. */
const InspectionPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const { call, print } = useEngine();
  const run = useRun();
  const [typed, setTyped] = useState<
    Readonly<Record<string, boolean | number | null>>
  >({});
  const form = useFields({
    fields: {
      inspector: {
        kind: "ref",
        label: "Kontrol eden",
        record: "employee",
        display: "name",
        table: "employee_staff",
        filters: { active: true },
      },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    },
  });
  const load = useRecord("inspection", id, () =>
    call<readonly Reading[]>("quality.inspection.detail", { inspection: id })
  );
  const steps = useSteps(load.reload);
  useUnsavedWork(Object.keys(typed).length > 0);
  const back = {
    label: "Kalite",
    onClick: () => navigation.navigate({ view: "quality" }),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Kontrol", back, load })} />;
  const { detail: readings, row } = load.data;
  const code = row["code"] as string;
  const result = row["result"] as string;
  const isPending = result === "pending";
  const complete = async (): Promise<void> => {
    const missing = readings.filter(
      ({ point, sample }) => (typed[keyOf(point, sample)] ?? null) === null
    ).length;
    if (missing > 0) {
      toast.warning(
        missing === readings.length
          ? "Ölçümleri tabloya yazın."
          : `${String(missing)} ölçüm yazılmadı.`
      );
      return;
    }
    const { inspector, note } = form.read();
    const answer = await run<{
      readonly result: string;
      readonly nonconformity: string | null;
    }>("quality.inspection.complete", {
      inspection: id,
      inspector: inspector ?? null,
      note: note ?? "",
      readings: readings.map(({ kind, point, sample }) => ({
        point,
        sample,
        ...(kind === "attribute"
          ? { ok: typed[keyOf(point, sample)] }
          : { value: typed[keyOf(point, sample)] }),
      })),
    });
    if (answer === undefined) return;
    setTyped({});
    if (answer.result === "passed") toast.success(`${code} geçti.`);
    else toast.warning(`${code} kaldı; uygunsuzluk açıldı.`);
    load.reload();
  };
  return (
    <>
      <RecordPage
        testId="inspection"
        title={`${code} · ${row["product_name"] as string}`}
        reference={code}
        status={statusOf("inspection", INSPECTION_RESULT_OPTIONS, result)}
        meta={[
          row["plan_name"],
          ...(row["lot_no"] === null ? [] : [`Lot ${row["lot_no"] as string}`]),
        ].join(" · ")}
        back={back}
        {...(isPending
          ? {
              nextStep: {
                label: "Kontrolü tamamla",
                isWrite: true,
                onClick: () => complete(),
              },
            }
          : {})}
        actions={
          isPending
            ? []
            : [
                act(
                  "print",
                  "Kontrol raporunu yazdır",
                  () => print({ output: OUTPUT.inspectionReport, record: id }),
                  { isWrite: false }
                ),
              ]
        }
        tabs={[
          {
            id: "summary",
            label: "Ölçümler",
            frame: "cards",
            content: (
              <>
                <ContentCard title="Ölçümler">
                  <ReadingsGrid
                    readings={readings}
                    typed={typed}
                    isReadOnly={!isPending}
                    onType={(key, value) =>
                      setTyped((before) => ({ ...before, [key]: value }))
                    }
                  />
                </ContentCard>
                <ContentCard title="Bilgiler">
                  <Facts
                    record="inspection"
                    row={row}
                    fields={[
                      "product_name",
                      "lot_no",
                      "stage",
                      "paper",
                      "opened_at",
                      ...(isPending
                        ? []
                        : ["completed_at", "inspector_name", "note"]),
                    ]}
                    links={{
                      product_name: () =>
                        navigation.navigate({
                          view: "product",
                          id: row["product"] as string,
                        }),
                      lot_no: () =>
                        navigation.navigate({
                          view: "lot",
                          id: row["lot"] as string,
                        }),
                      paper: () => navigation.navigate(paperOf(row)),
                    }}
                  />
                  {isPending ? <FormGrid>{form.draw()}</FormGrid> : null}
                </ContentCard>
                {result === "failed" && row["lot"] !== null ? (
                  <Related
                    record="nonconformity"
                    title="Uygunsuzluklar"
                    filters={{ lot: [row["lot"]] }}
                    columns={[
                      "description",
                      "quantity",
                      "decision",
                      "status",
                      "origin",
                      "opened_at",
                      "code",
                    ]}
                    empty="Uygunsuzluk yok."
                  />
                ) : null}
              </>
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

/** Uygunsuzluk: what was wrong, what was decided, and what keeps it from happening again. */
const NonconformityPage: FC<{
  readonly id: string;
  readonly tab?: string;
}> = ({ id, tab }) => {
  const navigation = useNavigation<Route>();
  const { call, has, print } = useEngine();
  const tabs = useTab(tab);
  const load = useRecord("nonconformity", id, async () => {
    const { total } = await call<{ readonly total: number }>(
      "quality.action:list",
      { filters: { nonconformity: [id] }, limit: 1 }
    );
    return total;
  });
  const steps = useSteps(load.reload);
  const list: Route = { view: "quality", tab: "nonconformities" };
  const back = {
    label: "Uygunsuzluklar",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return (
      <RecordPage {...loadingRecord({ title: "Uygunsuzluk", back, load })} />
    );
  const { detail: actionCount, row } = load.data;
  const code = row["code"] as string;
  const status = row["status"] as string;
  const isReceived = row["origin"] === "supplier";
  const amount = row["quantity"] as number;
  const decide = (): void =>
    steps.form({
      channel: "quality.nonconformity.decide",
      title: "Karar ver",
      submitLabel: "Kararı kaydet",
      done: "Karar yazıldı.",
      fields: {
        decision: {
          kind: "choice",
          label: "Karar",
          required: true,
          options: NONCONFORMITY_DECISION_OPTIONS.filter(
            ({ value }) => isReceived || value !== "return_to_supplier"
          ),
        },
        quantity: {
          kind: "number",
          label: `Miktar (${row["unit"] as string})`,
          scale: "qty4",
          required: true,
          min: 1,
          help: "Azaltırsanız kalanı kendi uygunsuzluğunda bekler.",
        },
        note: {
          kind: "text",
          label: "Kararın nedeni",
          required: true,
          multiline: true,
          maxLength: 1_000,
        },
        ...(row["lot"] === null
          ? {}
          : {
              lotState: {
                kind: "choice" as const,
                label: "Lotun durumu",
                options: LOT_STATE_OPTIONS,
                help: "Boş bırakılırsa kabulde serbest kalır, ötekilerde değişmez.",
              },
            }),
      },
      initial: { quantity: amount },
      input: ({ lotState, ...values }) => ({
        ...values,
        lotState: lotState ?? null,
        nonconformity: id,
      }),
    });
  const openAction = (): void =>
    newAction(
      steps,
      (action) => navigation.navigate({ view: "action", id: action }),
      {
        nonconformity: id,
        subject: `${code}: ${row["description"] as string}`.slice(0, 200),
      }
    );
  return (
    <>
      <RecordPage
        testId="nonconformity"
        title={`${code} · ${row["product_name"] as string}`}
        reference={code}
        status={statusOf("nonconformity", NONCONFORMITY_STATUS_OPTIONS, status)}
        meta={`${quantity(amount, row["unit"])} · ${instant(row["opened_at"])}`}
        back={back}
        {...(status === "open"
          ? { nextStep: { label: "Karar ver", isWrite: true, onClick: decide } }
          : actionCount === 0
            ? {
                nextStep: {
                  label: "Düzeltici faaliyet aç",
                  isWrite: true,
                  onClick: openAction,
                },
              }
            : {})}
        actions={[
          act(
            "print",
            "Uygunsuzluk raporunu yazdır",
            () => print({ output: OUTPUT.nonconformityReport, record: id }),
            { isWrite: false }
          ),
          ...(status === "open"
            ? [
                act("edit", "Düzenle", () =>
                  steps.record({
                    record: "nonconformity",
                    title: `${code} düzenle`,
                    row,
                  })
                ),
                act("action", "Düzeltici faaliyet aç", openAction),
                ...(row["inspection"] === null
                  ? [
                      act(
                        "remove",
                        "Sil",
                        () =>
                          steps.go({
                            channel: "quality.nonconformity:remove",
                            input: { id, version: row.version },
                            done: `${code} silindi.`,
                            undoneTo: { view: "nonconformity", id },
                            then: () => navigation.replace(list),
                          }),
                        { isDanger: true }
                      ),
                    ]
                  : []),
              ]
            : [
                ...(status === "decided"
                  ? [act("decide", "Kararı değiştir", decide)]
                  : []),
                act("withdraw", "Kararı geri al", () =>
                  steps.because({
                    channel: "quality.nonconformity.withdraw",
                    title: "Kararı geri al",
                    description:
                      row["decision"] === "accept" ||
                      row["decision"] === "rework"
                        ? "Lot yeniden karantinaya alınır."
                        : "Çıkan ürün stoğa geri girer.",
                    submitLabel: "Kararı geri al",
                    done: "Karar geri alındı.",
                    input: (reason) => ({ nonconformity: id, reason }),
                  })
                ),
              ]),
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
                    record="nonconformity"
                    row={row}
                    fields={[
                      "product_name",
                      "lot_no",
                      "origin",
                      "contact_name",
                      "work_order",
                      "inspection",
                      "description",
                      ...(status === "open"
                        ? []
                        : ["decision", "decided_at", "paper", "decision_note"]),
                    ]}
                    links={{
                      product_name: () =>
                        navigation.navigate({
                          view: "product",
                          id: row["product"] as string,
                        }),
                      lot_no: () =>
                        navigation.navigate({
                          view: "lot",
                          id: row["lot"] as string,
                        }),
                      contact_name: () =>
                        navigation.navigate({
                          view: "contact",
                          id: row["contact"] as string,
                        }),
                      work_order: () =>
                        navigation.navigate({
                          view: "work-order",
                          id: row["order"] as string,
                        }),
                    }}
                  />
                </ContentCard>
                <Related
                  record="corrective_action"
                  title="Düzeltici faaliyetler"
                  filters={{ nonconformity: [id] }}
                  columns={[
                    "subject",
                    "owner_name",
                    "status",
                    "due_on",
                    "done_on",
                    "code",
                  ]}
                  empty="Düzeltici faaliyet açılmadı."
                />
              </>
            ),
          },
          ...(has("attachments")
            ? [
                {
                  id: "papers",
                  label: "Ekler",
                  frame: "cards" as const,
                  content: (
                    <PapersCard
                      of="nonconformity"
                      id={id}
                      title="Fotoğraflar ve belgeler"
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

/** Düzeltici faaliyet: the cause, the work, and whether it helped. */
const ActionPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const { print } = useEngine();
  const load = useRecord("corrective_action", id);
  const steps = useSteps(load.reload);
  const list: Route = { view: "quality", tab: "actions" };
  const back = {
    label: "Düzeltici faaliyetler",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return (
      <RecordPage
        {...loadingRecord({ title: "Düzeltici faaliyet", back, load })}
      />
    );
  const { row } = load.data;
  const code = row["code"] as string;
  const status = row["status"] as string;
  const complete = (): void =>
    steps.form({
      channel: "quality.action.complete",
      title: "Faaliyeti tamamla",
      submitLabel: "Tamamla",
      done: "Faaliyet tamamlandı; etkinliği denetlenecek.",
      canUndo: true,
      fields: {
        cause: {
          kind: "text",
          label: "Neden oldu",
          required: true,
          multiline: true,
          maxLength: 1_000,
        },
        work: {
          kind: "text",
          label: "Ne yapıldı",
          required: true,
          multiline: true,
          maxLength: 1_000,
        },
        doneOn: { kind: "date", label: "Tamamlandığı gün", required: true },
      },
      initial: {
        cause: row["cause"],
        work: row["action"],
        doneOn: today(),
      },
      input: (values) => ({ ...values, action: id }),
    });
  const check = (): void =>
    steps.form({
      channel: "quality.action.check",
      title: "Etkinlik kontrolü",
      submitLabel: "Kaydet",
      done: "Etkinlik kontrolü yazıldı.",
      canUndo: true,
      fields: {
        isEffective: {
          kind: "choice",
          label: "Etkili oldu mu",
          required: true,
          options: [
            { value: "yes", label: "Evet, hata yinelenmedi" },
            { value: "no", label: "Hayır, yeniden açılsın" },
          ],
        },
        dueOn: {
          kind: "date",
          label: "Yeni son gün",
          required: true,
          visibleWhen: { field: "isEffective", is: "no" },
        },
        checkedOn: { kind: "date", label: "Bakıldığı gün", required: true },
        note: {
          kind: "text",
          label: "Neye bakıldı",
          required: true,
          multiline: true,
          maxLength: 1_000,
        },
      },
      initial: { isEffective: "yes", checkedOn: today() },
      input: ({ isEffective, ...values }) => ({
        ...values,
        isEffective: isEffective === "yes",
        action: id,
      }),
    });
  return (
    <>
      <RecordPage
        testId="action"
        title={`${code} · ${row["subject"] as string}`}
        reference={code}
        status={statusOf("corrective_action", ACTION_STATUS_OPTIONS, status)}
        meta={`Son gün ${day(row["due_on"])}${row["is_late"] === true ? ", geçti" : ""}`}
        back={back}
        {...(status === "open"
          ? { nextStep: { label: "Tamamla", isWrite: true, onClick: complete } }
          : status === "done"
            ? {
                nextStep: {
                  label: "Etkinliği denetle",
                  isWrite: true,
                  onClick: check,
                },
              }
            : {})}
        actions={[
          act(
            "print",
            "Düzeltici faaliyet formunu yazdır",
            () => print({ output: OUTPUT.actionForm, record: id }),
            { isWrite: false }
          ),
          ...(status === "open"
            ? [
                act("edit", "Düzenle", () =>
                  steps.record({
                    record: "corrective_action",
                    title: `${code} düzenle`,
                    row,
                  })
                ),
                act(
                  "remove",
                  "Sil",
                  () =>
                    steps.go({
                      channel: "quality.action:remove",
                      input: { id, version: row.version },
                      done: `${code} silindi.`,
                      undoneTo: { view: "action", id },
                      then: () => navigation.replace(list),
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
                record="corrective_action"
                row={row}
                fields={[
                  "subject",
                  "owner_name",
                  "due_on",
                  "done_on",
                  "checked_on",
                  "nonconformity_code",
                  "cause",
                  "action",
                  "check_note",
                ]}
                links={{
                  nonconformity_code: () =>
                    navigation.navigate({
                      view: "nonconformity",
                      id: row["nonconformity"] as string,
                    }),
                }}
              />
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export {
  ActionPage,
  InspectionPage,
  NonconformityPage,
  openNonconformity,
  QualityPage,
};
