import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { RecordPage, useNavigation } from "@handijitcom/app-kit/react";
import {
  labelOf,
  OPERATION_EVENT_OPTIONS,
  OPERATION_STATUS_OPTIONS,
  OUTPUT,
  POSTING_KIND_OPTIONS,
  WORK_ORDER_STATUS_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { Alert, formatNumber, toast } from "@handijitcom/ui";
import type { FC, ReactElement } from "react";

import {
  Badge,
  Badges,
  Fact,
  Facts,
  instant,
  loadingRecord,
  NONE,
  price,
  quantity,
  statusOf,
  useDefinition,
} from "../kit";
import type { ActionField, ActionValues } from "../form";
import type { Row } from "../kit";
import { RecordList } from "../list";
import { OperationButtons, operationState } from "../operations";
import type { Operation } from "../operations";
import { useDrawings } from "../papers";
import {
  act,
  actions,
  col,
  FIXED,
  Lines,
  Link,
  LOGGED,
  MONEY,
  NUMERIC,
  Related,
  RowButton,
  useListTabs,
  useTab,
} from "../parts";
import type { Route } from "../routes";
import { useRecord, useSteps } from "../steps";
import type { Steps } from "../steps";
import { IssueDialog } from "./IssueDialog";
import { formatDay } from "@handijitcom/app-kit";
import { today } from "@handijitcom/date";
import type { Material } from "./IssueDialog";

type Filters = Readonly<Record<string, unknown>>;

const COLUMNS = [
  "product_name",
  "contact_name",
  "planned_qty",
  "good_qty",
  "left_qty",
  "scrap_qty",
  "status",
  "due_on",
  "code",
  "order_number",
  "lot_no",
] as const;

/** Prints an order's föy with its product's drawings. */
const usePrintTraveler = (): ((
  order: string,
  product: string
) => Promise<void>) => {
  const { print } = useEngine();
  const drawingsOf = useDrawings();
  return async (order, product) => {
    const images = await drawingsOf(product);
    await print({ output: OUTPUT.traveler, record: order, params: { images } });
  };
};
const PRINT_TRAVELER = { kind: "boolean", label: "Föyü yazdır" } as const;

/** Emri aç: what, how many and by when; its page opens on the order at work. */
const useNewWorkOrder = (
  steps: Pick<Steps, "form">
): ((onSaved: (id: string) => void, initial?: Filters) => void) => {
  const fields = useDefinition("work_order").fields as Readonly<
    Record<string, ActionField>
  >;
  const printTraveler = usePrintTraveler();
  return (onSaved, initial = {}) => {
    let asked: ActionValues = {};
    steps.form({
      channel: "workorders.open",
      title: "Yeni üretim emri",
      submitLabel: "Emri aç",
      done: "Üretim emri açıldı.",
      confirm: ({ due_on: due }) =>
        typeof due === "string" && due < today()
          ? `Termin geçmiş bir gün: ${formatDay(due)}. Emir böyle mi açılsın?`
          : null,
      testId: "new-work-order",
      fields: {
        ...Object.fromEntries(
          [
            "product",
            "planned_qty",
            "due_on",
            "priority",
            "warehouse",
            "note",
          ].map((key) => [key, fields[key] as ActionField])
        ),
        isToPrint: PRINT_TRAVELER,
        isDraft: {
          kind: "boolean",
          label: "Taslak olarak beklesin",
          help: "Malzeme ayrılmaz, föyü basılmaz; sonra emrin sayfasından başlatırsınız.",
        },
      },
      more: ["priority", "warehouse", "note", "isDraft"],
      initial: { priority: 0, isToPrint: true, isDraft: false, ...initial },
      input: ({ isDraft, isToPrint, ...values }) => {
        asked = {
          isToPrint: isToPrint === true && isDraft !== true,
          ...values,
        };
        return {
          ...values,
          note: values["note"] ?? "",
          isToStart: isDraft !== true,
        };
      },
      then: ({ id }: { readonly id: string }) => {
        onSaved(id);
        if (asked["isToPrint"] === true)
          void printTraveler(id, asked["product"] as string);
      },
    });
  };
};

/** Üretim emirleri: what is being made, by where it stands. */
const WorkOrdersPage: FC<{
  readonly tab?: string;
  readonly filters?: Filters;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const steps = useSteps(() => undefined);
  const newWorkOrder = useNewWorkOrder(steps);
  const state = (id: string, label: string, status: string) => ({
    id,
    label,
    record: "workorders.order",
    filters: { status: [status] },
  });
  const {
    current,
    filters: fixed,
    frame,
  } = useListTabs({
    view: "work-orders",
    title: "Üretim emirleri",
    tab: tab ?? (filters === undefined ? undefined : "all"),
    items: [
      state("draft", "Taslak", "draft"),
      state("released", "Sırada", "released"),
      state("in-progress", "Üretimde", "in_progress"),
      state("completed", "Tamamlandı", "completed"),
      { id: "all", label: "Tümü", record: "workorders.order" },
    ],
  });
  const open = (id: string): void =>
    navigation.navigate({ view: "work-order", id });
  return (
    <RecordList
      key={current}
      frame={frame}
      record="work_order"
      label="Üretim emirleri"
      fixed={fixed}
      filters={filters}
      columns={COLUMNS}
      placeholder="Emir no ya da ürün"
      empty={{
        title: "Üretim emri yok.",
        description: "Emri siparişten ya da buradan açın.",
      }}
      add={{
        label: "Yeni üretim emri",
        isWrite: true,
        onClick: () => newWorkOrder(open),
      }}
      onOpen={({ id }) => open(id)}
    >
      {() => steps.dialog}
    </RecordList>
  );
};

type Step = Operation & {
  readonly seq: number;
  readonly workcenter: string;
  readonly workcenterName: string;
  readonly setupMinutes: number;
  readonly unitSeconds: number;
  readonly handed: number;
  readonly good: number;
  readonly scrap: number;
  readonly runMinutes: number;
};
type Posting = {
  readonly id: string;
  readonly kind: "issue" | "output";
  readonly at: string;
  readonly note: string;
  readonly isReversed: boolean;
  readonly reverseReason: string;
  readonly isOfEntry: boolean;
  readonly scrap: number;
  readonly scrapReason: string | null;
  readonly lines: readonly {
    readonly name: string;
    readonly unit: string;
    readonly quantity: number;
    readonly lot: string | null;
    readonly lotNo: string | null;
  }[];
};
type Cost = {
  readonly material: number;
  readonly conversion: number;
  readonly overhead: number;
  readonly total: number;
};
type OrderCost = {
  readonly actual: Cost;
  readonly standard: Cost;
  readonly difference: Cost;
  readonly unit: number | null;
  readonly good: number;
};
type LogLine = {
  readonly id: string;
  readonly operation: string;
  readonly event: string;
  readonly quantity: number | null;
  readonly at: string;
  readonly reason: string | null;
  readonly justification: string;
  readonly employee: string | null;
  readonly reverseReason: string | null;
  readonly isReversed: boolean;
};
type Detail = {
  readonly materials: readonly Material[];
  readonly operations: readonly Step[];
  readonly log: readonly LogLine[];
  readonly postings: readonly Posting[];
  readonly received: number;
  /** What the entries say was spoilt; the operations' scrap is theirs. */
  readonly spoilt: number;
  readonly history: readonly {
    readonly at: string;
    readonly status: string;
    readonly reason: string;
  }[];
  readonly cost: OrderCost | null;
};

/** What a cost is made of, against what the recipe says. */
const CostTable = ({ cost }: { readonly cost: OrderCost }): ReactElement => {
  // What the recipe says is counted for sound goods: before the first there is nothing to compare.
  const against = (amount: number): string =>
    cost.good === 0 ? NONE : price(amount);
  return (
    <Lines<{ readonly id: keyof Cost; readonly label: string }>
      title="Maliyet"
      rows={[
        { id: "material", label: "Malzeme" },
        { id: "conversion", label: "İşçilik ve makine" },
        { id: "overhead", label: "Genel gider" },
        { id: "total", label: "Toplam" },
      ]}
      keyOf={({ id }) => id}
      empty=""
      columns={[
        col("label", "Kalem", ({ label }) => label, FIXED),
        col(
          "standard",
          "Standart",
          ({ id }) => against(cost.standard[id]),
          MONEY
        ),
        col("actual", "Gerçekleşen", ({ id }) => price(cost.actual[id]), MONEY),
        col("difference", "Fark", ({ id }) => against(cost.difference[id]), {
          ...MONEY,
          ...FIXED,
        }),
      ]}
      footer={
        cost.unit === null
          ? "Standart ve birim maliyet, sağlam ürün çıkınca görünür."
          : `Birim maliyet ${price(cost.unit)} (KDV hariç)`
      }
    />
  );
};

const MaterialsTable = ({
  materials,
}: {
  readonly materials: readonly Material[];
}): ReactElement => (
  <Lines<Material>
    title="Malzemeler"
    rows={materials}
    keyOf={({ material, operation, product }) =>
      material ?? `${product}|${String(operation)}`
    }
    empty="Reçetede bileşen yok."
    columns={[
      col(
        "name",
        "Malzeme",
        ({ name, product }) => <Link view="product" id={product} text={name} />,
        FIXED
      ),
      col(
        "operation",
        "Operasyon",
        ({ operation }) => operation ?? NONE,
        NUMERIC
      ),
      col("required", "Gereken", (m) => quantity(m.required, m.unit), NUMERIC),
      col("issued", "Çekilen", (m) => quantity(m.issued, m.unit), NUMERIC),
      col("free", "Kullanılabilir", (m) => quantity(m.free, m.unit), NUMERIC),
      col(
        "missing",
        "Durum",
        ({ missing, unit }) => (
          <Badge
            {...(missing > 0
              ? { label: `Eksik ${quantity(missing, unit)}`, tone: "warning" }
              : { label: "Yeterli", tone: "success" })}
          />
        ),
        FIXED
      ),
    ]}
  />
);

type Fault = {
  readonly equipment: string;
  readonly name: string;
  readonly state: "due" | "faulty";
};

/** Before a draft starts: which materials are short and which machines do not work. */
const StartNotes = ({
  detail: { materials },
  row,
}: {
  readonly row: Row;
  readonly detail: Detail;
}): ReactElement => {
  const { call, has } = useEngine();
  const stations = useLoad(async () => {
    const recipe = await call<{
      readonly operations: readonly { readonly workcenter: string }[] | null;
    }>("bom.bom:get", row["recipe"]);
    const workcenters = [
      ...new Set((recipe.operations ?? []).map(({ workcenter }) => workcenter)),
    ];
    return !has("equipment") || workcenters.length === 0
      ? []
      : call<readonly Fault[]>("equipment.station.status", { workcenters });
  }, [row.id]);
  const short = materials.filter(({ missing }) => missing > 0);
  return (
    <div className="mfg-cards">
      {(stations.data ?? []).map(({ equipment, name, state }) => (
        <Alert key={equipment} tone="warning">
          {state === "faulty"
            ? `${name} arızalı. Emri yine de başlatabilirsiniz.`
            : `${name} için bakım zamanı geldi.`}
        </Alert>
      ))}
      {short.length === 0 ? (
        <p>Malzemenin hepsi var; emre ayrılır.</p>
      ) : (
        <Alert tone="warning" title="Eksik malzeme">
          {`${short.map(({ missing, name, unit }) => `${name} ${quantity(missing, unit)}`).join(", ")}. Emri yine de başlatabilirsiniz.`}
        </Alert>
      )}
    </div>
  );
};

/** A work order: what it takes, where it runs, what it gave and what it cost. */
const WorkOrderPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const { call, has, print } = useEngine();
  const printTraveler = usePrintTraveler();
  const load = useRecord("work_order", id, () =>
    call<Detail>("workorders.detail", { order: id })
  );
  const steps = useSteps(load.reload);
  const tabs = useTab(tab);
  const list: Route = { view: "work-orders" };
  const back = {
    label: "Üretim emirleri",
    onClick: () => navigation.navigate(list),
  };
  if (load.data === null)
    return (
      <RecordPage {...loadingRecord({ title: "Üretim emri", back, load })} />
    );
  const { detail, row } = load.data;
  const {
    cost,
    history,
    log,
    materials,
    operations,
    postings,
    received,
    spoilt,
  } = detail;
  const code = row["code"] as string;
  const status = row["status"] as string;
  const unit = row["unit"];
  const isOpen = ["completed", "in_progress", "released"].includes(status);
  const order = { order: id };
  const last = operations.at(-1);
  const toReceive =
    (last === undefined ? (row["planned_qty"] as number) - spoilt : last.good) -
    received;
  // The rest goes by the recipe as the goods come in.
  const isToIssue = materials.some(
    ({ isLotTracked, issued, required }) => isLotTracked && required > issued
  );
  const isToMake = materials.some(
    ({ isMade, missing }) => isMade && missing > 0
  );

  const traveler = (): Promise<void> =>
    printTraveler(id, row["product"] as string);
  const start = (): void => {
    const isShort = materials.some(({ missing }) => missing > 0);
    let isToPrint = false;
    steps.form({
      channel: "workorders.release",
      title: `Emri başlat · ${code}`,
      submitLabel: "Başlat",
      done: `${code} başladı.`,
      testId: "release",
      children: <StartNotes row={row} detail={detail} />,
      fields: {
        ...(isShort
          ? {
              reason: {
                kind: "text",
                label: "Eksikle başlama nedeni",
                maxLength: 1_000,
              } as const,
            }
          : {}),
        isToPrint: PRINT_TRAVELER,
      },
      initial: { isToPrint: true },
      input: (values) => {
        isToPrint = values["isToPrint"] === true;
        return { ...order, reason: values["reason"] ?? "" };
      },
      then: () => {
        load.reload();
        if (isToPrint) void traveler();
      },
    });
  };
  const issue = (): void =>
    steps.show(
      <IssueDialog
        order={id}
        materials={materials}
        onClose={steps.close}
        onDone={() => {
          steps.close();
          load.reload();
        }}
      />
    );
  const receive = (): Promise<void> =>
    call<Row>("catalog.product:get", row["product"]).then((product) =>
      steps.form({
        channel: "workorders.receiveOutput",
        title: "Mamul gir",
        submitLabel: "Mamulü gir",
        done: "Mamul depoya girdi.",
        // With operations the last one says how many there are, and the rest is refused.
        confirm: ({ quantity: entered, scrap }) => {
          const made = ((entered ?? 0) as number) + ((scrap ?? 0) as number);
          return last === undefined && made > toReceive
            ? `Emir ${quantity(row["planned_qty"] as number, unit)} için açıldı, bu girişle ${quantity(received + spoilt + made, unit)} olur. Fazlasının malzemesi de stoktan düşer.`
            : null;
        },
        more: ["warehouse", "note"],
        fields: {
          quantity: {
            kind: "number",
            label: `Miktar (${unit as string})`,
            scale: "qty4",
            // All of it may have been spoilt.
            ...(last === undefined ? { min: 0 } : { required: true, min: 1 }),
          },
          ...(last === undefined
            ? {
                scrap: {
                  kind: "number",
                  label: `Fire (${unit as string})`,
                  scale: "qty4",
                  min: 0,
                  help: "Bozuk çıkan. Malzemesi stoktan düşer, depoya girmez.",
                } as const,
                scrapReason: {
                  kind: "ref",
                  label: "Fire nedeni",
                  record: "reason",
                  display: "name",
                  table: "mfg_reason",
                  filters: { kind: ["scrap"] },
                } as const,
              }
            : {}),
          ...(product["lot_tracked"] === true && row["lot_no"] === null
            ? {
                lotNo: {
                  kind: "text",
                  label: "Lot no",
                  maxLength: 60,
                  help: "Boş bırakılırsa program verir.",
                } as const,
                ...(product["expiry_kind"] === "none"
                  ? {}
                  : {
                      expiresOn: {
                        kind: "date",
                        label:
                          product["expiry_kind"] === "use_by"
                            ? "Son tüketim tarihi"
                            : "Tavsiye edilen tüketim tarihi",
                        required: true,
                      } as const,
                    }),
              }
            : {}),
          warehouse: {
            kind: "ref",
            label: "Depo",
            record: "warehouse",
            display: "name",
            table: "stock_warehouse",
            help: "Boş bırakılırsa ürünün deposu kullanılır.",
          },
          note: { kind: "text", label: "Not", maxLength: 1_000 },
        },
        initial: {
          quantity: toReceive > 0 ? toReceive : null,
          warehouse: row["warehouse"],
        },
        input: ({ lotNo, note, quantity: entered, scrap, ...values }) => ({
          ...order,
          ...values,
          // Nothing and none are the same here.
          quantity: entered === 0 ? null : entered,
          ...(last === undefined
            ? { scrap: scrap === 0 ? null : (scrap ?? null) }
            : {}),
          lotNo: lotNo ?? "",
          note: note ?? "",
        }),
        then: ({
          isClosed,
          lotNo,
        }: {
          readonly lotNo: string | null;
          readonly isClosed: boolean;
        }) => {
          if (lotNo !== null) toast.info(`Lot: ${lotNo}`);
          if (isClosed)
            toast.success(`Planlanan miktar doldu, ${code} kapandı.`);
          load.reload();
        },
      })
    );
  const close = (): Promise<void> =>
    steps.go({
      channel: "workorders.close",
      input: order,
      done: `${code} kapatıldı.`,
    });
  const nextStep =
    status === "draft"
      ? { label: "Başlat", onClick: start }
      : !isOpen
        ? undefined
        : toReceive > 0 && last !== undefined
          ? { label: "Mamul gir", onClick: receive }
          : isToIssue
            ? { label: "Malzeme çek", onClick: issue }
            : last === undefined && toReceive > 0
              ? { label: "Mamul gir", onClick: receive }
              : // Less than planned was made and nothing goes on: it is closed by hand.
                status === "completed" && received + spoilt > 0
                ? { label: "Kapat", onClick: close }
                : undefined;

  return (
    <>
      <RecordPage
        testId="work-order"
        title={`${code} · ${row["product_name"] as string}`}
        reference={code}
        status={statusOf("work_order", WORK_ORDER_STATUS_OPTIONS, status)}
        meta={[
          ...(row["contact_name"] === null
            ? []
            : [row["contact_name"] as string]),
          quantity(row["planned_qty"] as number, unit),
          `Sağlam ${quantity(row["good_qty"] as number, unit)}`,
          ...((row["scrap_qty"] as number) > 0
            ? [`Fire ${quantity(row["scrap_qty"] as number, unit)}`]
            : []),
          ...(row["is_late"] === true ? ["Termini geçti"] : []),
          ...(row["is_short"] === true ? ["Eksik malzeme"] : []),
        ].join(" · ")}
        back={back}
        {...(nextStep === undefined
          ? {}
          : { nextStep: { ...nextStep, isWrite: true } })}
        secondaryActions={
          status === "draft"
            ? []
            : [act("traveler", "Föyü yazdır", traveler, { isWrite: false })]
        }
        actions={[
          ...(status === "draft"
            ? []
            : [
                act(
                  "pick-list",
                  "Çekme listesini yazdır",
                  () => print({ output: OUTPUT.pickList, record: id }),
                  { isWrite: false }
                ),
              ]),
          ...(status === "closed" || status === "cancelled"
            ? []
            : [
                act("edit", "Düzenle", () =>
                  steps.record({
                    record: "work_order",
                    title: "Üretim emrini düzenle",
                    size: "standard",
                    row,
                  })
                ),
              ]),
          ...(isToMake
            ? [
                act("missing", "Eksik yarı mamule emir aç", () =>
                  steps.go({
                    channel: "workorders.createMissing",
                    input: order,
                    done: "Eksik yarı mamul emirleri açıldı.",
                    canUndo: true,
                  })
                ),
              ]
            : []),
          ...(isOpen
            ? [
                act("issue", "Malzeme çek", issue),
                act("receive", "Mamul gir", receive),
                act("close", "Kapat", close),
              ]
            : []),
          ...(status === "released"
            ? [
                act("withdraw", "Taslağa al", () =>
                  steps.go({
                    channel: "workorders.withdraw",
                    input: order,
                    done: `${code} taslağa alındı.`,
                  })
                ),
              ]
            : []),
          ...(status === "closed"
            ? [
                act("reopen", "Yeniden aç", () =>
                  steps.because({
                    channel: "workorders.reopen",
                    isOptional: true,
                    title: "Emri yeniden aç",
                    submitLabel: "Yeniden aç",
                    done: `${code} yeniden açıldı.`,
                    input: (reason) => ({ ...order, reason }),
                  })
                ),
              ]
            : []),
          ...(status === "draft"
            ? [
                act(
                  "remove",
                  "Sil",
                  () =>
                    steps.go({
                      channel: "workorders.order:remove",
                      input: { id, version: row.version },
                      done: `${code} silindi.`,
                      undoneTo: { view: "work-order", id },
                      then: () => navigation.replace(list),
                    }),
                  { isDanger: true }
                ),
              ]
            : []),
          ...(isOpen
            ? [
                act(
                  "cancel",
                  "İptal et",
                  () =>
                    steps.because({
                      channel: "workorders.cancel",
                      isOptional: true,
                      title: "Emri iptal et",
                      submitLabel: "İptal et",
                      done: `${code} iptal edildi.`,
                      input: (reason) => ({ ...order, reason }),
                    }),
                  { isDanger: true }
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
                record="work_order"
                row={row}
                fields={[
                  "code",
                  "product_name",
                  "planned_qty",
                  "good_qty",
                  "left_qty",
                  "scrap_qty",
                  "due_on",
                  "contact_name",
                  "order_number",
                  "revision",
                  "lot_no",
                  "release_note",
                  "note",
                ]}
                links={{
                  product_name: () =>
                    navigation.navigate({
                      view: "product",
                      id: row["product"] as string,
                    }),
                  order_number: () =>
                    navigation.navigate({
                      view: "order",
                      id: row["customer_order"] as string,
                    }),
                  lot_no: () =>
                    navigation.navigate({
                      view: "lot",
                      id: row["lot"] as string,
                    }),
                }}
              >
                {row["priority"] === 0 ? null : (
                  <Fact label="Öncelik">{`Öncelikli (${String(row["priority"])}, en çok 9)`}</Fact>
                )}
              </Facts>
            ),
          },
          {
            id: "materials",
            label: "Malzemeler",
            count: materials.length,
            frame: "cards",
            content: (
              <>
                <MaterialsTable materials={materials} />
                {postings.length === 0 ? null : (
                  <Lines<Posting>
                    title="Malzeme ve mamul kayıtları"
                    rows={postings}
                    keyOf={(posting) => posting.id}
                    empty=""
                    columns={[
                      col("at", "Zaman", ({ at }) => instant(at), FIXED),
                      col("kind", "Kayıt", ({ isReversed, kind }) => (
                        <Badges
                          of={[
                            {
                              label: labelOf(POSTING_KIND_OPTIONS, kind),
                              tone: kind === "issue" ? "info" : "success",
                            },
                            isReversed && {
                              label: "Geri alındı",
                              tone: "neutral",
                            },
                          ]}
                        />
                      )),
                      col("lines", "Ürünler", ({ lines, scrap, scrapReason }) =>
                        [
                          ...lines.map((line) =>
                            [
                              line.name,
                              line.lotNo,
                              quantity(line.quantity, line.unit),
                            ]
                              .filter(Boolean)
                              .join(" · ")
                          ),
                          ...(scrap > 0
                            ? [
                                `Fire ${quantity(scrap, unit)} (${scrapReason ?? "nedeni yazılmadı"})`,
                              ]
                            : []),
                        ].join(", ")
                      ),
                      col(
                        "note",
                        "Not",
                        ({ note, reverseReason }) =>
                          [note, reverseReason].filter(Boolean).join(" · ") ||
                          NONE
                      ),
                      actions(({ id: posting, isOfEntry, isReversed, kind }) =>
                        isReversed ||
                        !(isOpen || status === "closed") ? null : (
                          <RowButton
                            onClick={() =>
                              steps.because({
                                channel: "workorders.posting.reverse",
                                isOptional: true,
                                title: `${labelOf(POSTING_KIND_OPTIONS, kind)} kaydını geri al`,
                                ...(isOfEntry
                                  ? {
                                      description:
                                        "Bu malzeme mamul girişiyle birlikte düştü; mamul girişi de geri alınır.",
                                    }
                                  : {}),
                                submitLabel: "Kaydı geri al",
                                done: "Kayıt geri alındı.",
                                input: (reason) => ({ posting, reason }),
                              })
                            }
                          >
                            Kaydı geri al
                          </RowButton>
                        )
                      ),
                    ]}
                  />
                )}
              </>
            ),
          },
          {
            id: "operations",
            label: "Operasyonlar",
            count: operations.length,
            frame: "cards",
            content: (
              <>
                <Lines<Step>
                  title="Operasyonlar"
                  rows={operations}
                  keyOf={(step) => step.id}
                  empty={
                    status === "draft"
                      ? "Operasyonlar emir başlayınca reçeteden gelir."
                      : "Reçetede operasyon yok; mamul doğrudan girilir."
                  }
                  columns={[
                    col("seq", "Sıra", ({ seq }) => seq, NUMERIC),
                    col("name", "Operasyon", ({ name }) => name, FIXED),
                    col(
                      "station",
                      "İstasyon",
                      ({ workcenterName }) => workcenterName
                    ),
                    col(
                      "handed",
                      "Gelen",
                      ({ handed }) => quantity(handed, unit),
                      NUMERIC
                    ),
                    col(
                      "good",
                      "Sağlam",
                      ({ good }) => quantity(good, unit),
                      NUMERIC
                    ),
                    col(
                      "scrap",
                      "Fire",
                      ({ scrap }) => quantity(scrap, unit),
                      NUMERIC
                    ),
                    col(
                      "time",
                      "Çalışma (dk)",
                      ({ runMinutes }) => formatNumber(runMinutes),
                      NUMERIC
                    ),
                    col("status", "Durum", (step) => (
                      <Badge
                        {...operationState(
                          step,
                          statusOf(
                            "operation",
                            OPERATION_STATUS_OPTIONS,
                            step.status
                          )
                        )}
                      />
                    )),
                    actions((step) =>
                      isOpen ? (
                        <OperationButtons
                          operation={step}
                          quantity={
                            step.handed - step.good - step.scrap || null
                          }
                          steps={steps}
                        />
                      ) : null
                    ),
                  ]}
                />
                {log.length === 0 ? null : (
                  <Lines<LogLine>
                    title="Üretim kayıtları"
                    rows={log}
                    keyOf={(line) => line.id}
                    empty=""
                    columns={[
                      col("at", "Zaman", ({ at }) => instant(at), FIXED),
                      col(
                        "operation",
                        "Operasyon",
                        ({ operation }) => operation
                      ),
                      col("event", "Kayıt", ({ event, isReversed }) =>
                        isReversed ? (
                          <Badge
                            label={`${labelOf(OPERATION_EVENT_OPTIONS, event)} · geri alındı`}
                            tone="neutral"
                          />
                        ) : (
                          labelOf(OPERATION_EVENT_OPTIONS, event)
                        )
                      ),
                      col(
                        "quantity",
                        "Adet",
                        (line) =>
                          line.quantity === null
                            ? NONE
                            : quantity(line.quantity, unit),
                        LOGGED
                      ),
                      col(
                        "reason",
                        "Neden",
                        ({ justification, reason, reverseReason }) =>
                          [reason, justification, reverseReason]
                            .filter(Boolean)
                            .join(" · ") || NONE
                      ),
                      col(
                        "employee",
                        "Çalışan",
                        ({ employee }) => employee ?? NONE
                      ),
                      actions(({ id: event, isReversed }) =>
                        isReversed || !isOpen ? null : (
                          <RowButton
                            onClick={() =>
                              steps.because({
                                channel: "shopfloor.event.reverse",
                                isOptional: true,
                                title: "Üretim kaydını geri al",
                                submitLabel: "Kaydı geri al",
                                done: "Üretim kaydı geri alındı.",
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
                )}
              </>
            ),
          },
          {
            id: "lots",
            label: "Lotlar",
            frame: "cards",
            content: (
              <Lines<{
                readonly key: string;
                readonly side: string;
                readonly lot: string;
                readonly lotNo: string;
                readonly name: string;
                readonly quantity: string;
              }>
                title="Lotlar"
                rows={postings
                  .filter(({ isReversed }) => !isReversed)
                  .flatMap(({ id: posting, kind, lines }) =>
                    lines.flatMap(({ lot, lotNo, name, ...line }, index) =>
                      lot === null
                        ? []
                        : [
                            {
                              key: `${posting}-${String(index)}`,
                              side: labelOf(POSTING_KIND_OPTIONS, kind),
                              lot,
                              lotNo: lotNo as string,
                              name,
                              quantity: quantity(line.quantity, line.unit),
                            },
                          ]
                    )
                  )}
                keyOf={({ key }) => key}
                empty="Bu emirde henüz lot yok."
                onOpen={({ lot }) =>
                  navigation.navigate({ view: "lot", id: lot })
                }
                columns={[
                  col(
                    "lot",
                    "Lot",
                    ({ lot, lotNo }) => (
                      <Link view="lot" id={lot} text={lotNo} />
                    ),
                    FIXED
                  ),
                  col("name", "Ürün", ({ name }) => name),
                  col("side", "Kayıt", ({ side }) => side),
                  col("quantity", "Miktar", (line) => line.quantity, LOGGED),
                ]}
              />
            ),
          },
          ...(has("quality")
            ? [
                {
                  id: "quality",
                  label: "Kalite",
                  frame: "cards" as const,
                  content: (
                    <>
                      <Related
                        record="inspection"
                        title="Kontroller"
                        filters={{ order: [id] }}
                        columns={[
                          "plan_name",
                          "lot_no",
                          "result",
                          "stage",
                          "opened_at",
                          "completed_at",
                          "inspector_name",
                          "code",
                        ]}
                        empty="Bu emirde kontrol yok."
                      />
                      <Related
                        record="nonconformity"
                        title="Uygunsuzluklar"
                        filters={{ order: [id] }}
                        columns={[
                          "description",
                          "quantity",
                          "decision",
                          "status",
                          "origin",
                          "lot_no",
                          "opened_at",
                          "code",
                        ]}
                        empty="Bu emirde uygunsuzluk yok."
                      />
                    </>
                  ),
                },
              ]
            : []),
          {
            id: "cost",
            label: "Maliyet",
            frame: "cards",
            content:
              cost === null ? (
                <Alert tone="info">
                  Maliyet, emir başlatılınca hesaplanır.
                </Alert>
              ) : (
                <CostTable cost={cost} />
              ),
          },
          {
            id: "history",
            label: "Geçmiş",
            frame: "cards",
            content: (
              <Lines<Detail["history"][number]>
                title="Geçmiş"
                rows={history}
                keyOf={({ at, status: to }) => `${at}${to}`}
                empty="Emir henüz taslak."
                columns={[
                  col("at", "Zaman", ({ at }) => instant(at), FIXED),
                  col("status", "Durum", ({ status: to }) => (
                    <Badge
                      {...statusOf("work_order", WORK_ORDER_STATUS_OPTIONS, to)}
                    />
                  )),
                  col("reason", "Neden", ({ reason }) => reason || NONE),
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

export type { Cost };
export { CostTable, useNewWorkOrder, WorkOrderPage, WorkOrdersPage };
