import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { HomePage, useNavigation, useOpen } from "@handijitcom/app-kit/react";
import type { ComponentProps, FC } from "react";
import { ClipboardPlus } from "react-bootstrap-icons";

import { day, quantity } from "../kit";
import type { Row } from "../kit";
import type { Route } from "../routes";
import { useWorkshop } from "../scan";
import { useSteps } from "../steps";
import { newWorkOrder } from "./WorkOrderPages";

type Waiting = {
  readonly kind: string;
  readonly filters: Readonly<Record<string, unknown>>;
  readonly total: number;
  readonly rows: readonly Row[];
};
type Today = {
  readonly produced: readonly {
    readonly product: string;
    readonly name: string;
    readonly unit: string;
    readonly quantity: number;
  }[];
  readonly waiting: readonly Waiting[];
};
type HomeProps = ComponentProps<typeof HomePage>;
type Tile = HomeProps["tiles"][number];
type Item = HomeProps["nextUp"][number];

const LATE = { label: "Geçti", tone: "danger" } as const;
const WAITS = { label: "Bekliyor", tone: "warning" } as const;
const text = (value: unknown): string => (value ?? "") as string;

/** What a waiting record says of itself, and where its page and its list are. */
const KINDS: Readonly<
  Record<
    string,
    {
      readonly view: Route["view"];
      readonly list: Pick<
        Extract<Route, { readonly filters?: unknown }>,
        "tab" | "view"
      >;
      readonly title: (row: Row) => string;
      readonly meta: (row: Row) => string;
      readonly status: NonNullable<Item["status"]>;
    }
  >
> = {
  faulty: {
    view: "equipment",
    list: { view: "maintenance", tab: "equipment" },
    title: ({ name }) => `${text(name)} arızalı`,
    meta: ({ workcenter_name: station }) => text(station),
    status: { label: "Arızalı", tone: "danger" },
  },
  lateOrders: {
    view: "work-order",
    list: { view: "work-orders", tab: "all" },
    title: ({ code, product_name: name }) => `${text(code)} · ${text(name)}`,
    meta: ({ due_on: due }) => `Termin ${day(due)}`,
    status: LATE,
  },
  expired: {
    view: "lot",
    list: { view: "stock", tab: "lots" },
    title: ({ lot_no: number, product_name: name }) =>
      `${text(number)} · ${text(name)}`,
    meta: ({ expires_on: on }) => `Tüketim tarihi ${day(on)}`,
    status: LATE,
  },
  lateOutsourcing: {
    view: "outsource",
    list: { view: "workshop", tab: "outsource" },
    title: ({ code, vendor_name: firm }) => `${text(code)} · ${text(firm)}`,
    meta: ({ expected_on: on }) => `${day(on)} günü dönecekti`,
    status: LATE,
  },
  lateActions: {
    view: "action",
    list: { view: "quality", tab: "actions" },
    title: ({ code, subject }) => `${text(code)} · ${text(subject)}`,
    meta: ({ due_on: on, owner_name: owner }) =>
      `${text(owner)}, son gün ${day(on)}`,
    status: LATE,
  },
  nonconformities: {
    view: "nonconformity",
    list: { view: "quality", tab: "nonconformities" },
    title: ({ code, product_name: name }) => `${text(code)} · ${text(name)}`,
    meta: () => "Uygunsuzluğun kararı yazılacak",
    status: WAITS,
  },
  inspections: {
    view: "inspection",
    list: { view: "quality", tab: "pending" },
    title: ({ code, product_name: name }) => `${text(code)} · ${text(name)}`,
    meta: ({ lot_no: lot }) =>
      lot === null ? "Kontrol bekliyor" : `Lot ${text(lot)}, kontrol bekliyor`,
    status: WAITS,
  },
  dueMaintenance: {
    view: "equipment",
    list: { view: "maintenance", tab: "due" },
    title: ({ name }) => text(name),
    meta: ({ next_on: on }) => (on === null ? "Bakım" : `Bakım ${day(on)}`),
    status: { label: "Bakım", tone: "warning" },
  },
  quarantined: {
    view: "lot",
    list: { view: "stock", tab: "lots" },
    title: ({ lot_no: number, product_name: name }) =>
      `${text(number)} · ${text(name)}`,
    meta: () => "Karantinada",
    status: WAITS,
  },
  expiring: {
    view: "lot",
    list: { view: "stock", tab: "lots" },
    title: ({ lot_no: number, product_name: name }) =>
      `${text(number)} · ${text(name)}`,
    meta: ({ expires_on: on }) => `Tüketim tarihi ${day(on)}`,
    status: { label: "Yaklaşıyor", tone: "warning" },
  },
};
/** Records shown of each kind; the rest are on its list. */
const NAMED = 3;

/** Bugün: what came off the benches, what is late or short, and what waits for a word. */
const TodayPage: FC = () => {
  const navigation = useNavigation<Route>();
  const open = useOpen<Route>();
  const { call, has } = useEngine();
  const { round } = useWorkshop();
  const load = useLoad(() => call<Today>("dashboard.today"), [round]);
  const steps = useSteps(load.reload);
  const { data } = load;
  const waiting = new Map(
    (data?.waiting ?? []).map((each) => [each.kind, each])
  );
  const count = (kind: string): number => waiting.get(kind)?.total ?? 0;
  const to =
    (
      list: Pick<
        Extract<Route, { readonly filters?: unknown }>,
        "tab" | "view"
      >,
      kind?: string
    ) =>
    (): void => {
      const filters =
        kind === undefined ? undefined : waiting.get(kind)?.filters;
      navigation.navigate({
        ...list,
        ...(filters === undefined ? {} : { filters }),
      });
    };
  const late = count("lateOrders");
  const [first] = data?.produced ?? [];
  const faulty = count("faulty");
  const tiles: readonly Tile[] = [
    {
      id: "due",
      label: "Termini gelen emirler",
      count: late + count("dueOrders"),
      tone:
        late > 0 ? "danger" : count("dueOrders") > 0 ? "warning" : "neutral",
      hint:
        late > 0 ? `${String(late)} emrin termini geçti` : "Önümüzdeki 7 gün",
      onOpen: to(
        { view: "work-orders", tab: "all" },
        late > 0 ? "lateOrders" : "dueOrders"
      ),
    },
    {
      id: "short",
      label: "Eksik malzemeli emirler",
      count: count("shortOrders"),
      tone: count("shortOrders") > 0 ? "warning" : "neutral",
      hint: "Eksikleri Satın alma'dan sipariş edin",
      onOpen: to({ view: "work-orders", tab: "all" }, "shortOrders"),
    },
    {
      id: "produced",
      label: "Bugün üretilen",
      count:
        first === undefined
          ? "0"
          : (data?.produced.length ?? 0) === 1
            ? quantity(first.quantity, first.unit)
            : `${String(data?.produced.length ?? 0)} ürün`,
      tone: "neutral",
      hint:
        first === undefined
          ? "Henüz mamul çıkmadı"
          : (data?.produced ?? [])
              .slice(0, 2)
              .map(
                (each) => `${each.name}: ${quantity(each.quantity, each.unit)}`
              )
              .join(", "),
      onOpen: () =>
        navigation.navigate({ view: "report", id: "shopfloor.daily" }),
    },
    ...(has("quality")
      ? [
          {
            id: "inspections",
            label: "Bekleyen kontroller",
            count: count("inspections"),
            tone: count("inspections") > 0 ? "warning" : "neutral",
            hint: "Lotu kontrolden geçince kullanılır",
            onOpen: to({ view: "quality", tab: "pending" }),
          } as const,
        ]
      : []),
    ...(has("equipment")
      ? [
          {
            id: "maintenance",
            label: "Bakım ve arıza",
            count: faulty + count("dueMaintenance"),
            tone:
              faulty > 0
                ? "danger"
                : count("dueMaintenance") > 0
                  ? "warning"
                  : "neutral",
            hint:
              faulty > 0
                ? `${String(faulty)} makine arızalı`
                : "Bakımı gelen makineler",
            onOpen: to({
              view: "maintenance",
              tab: faulty > 0 ? "breakdowns" : "due",
            }),
          } as const,
        ]
      : []),
  ];
  const nextUp = Object.entries(KINDS).flatMap(
    ([kind, { list, meta, status, title, view }]): readonly Item[] => {
      const found = waiting.get(kind);
      if (found === undefined) return [];
      const shown = found.rows.slice(0, NAMED);
      return [
        ...shown.map((row) => ({
          id: `${kind}-${row.id}`,
          title: title(row),
          meta: meta(row),
          status,
          onOpen: open(view, row.id) as () => void,
        })),
        ...(found.total > shown.length
          ? [
              {
                id: `${kind}-more`,
                title: `${String(found.total - shown.length)} kayıt daha`,
                meta: `${title(shown[0] as Row)} ile aynı durumda`,
                status,
                onOpen: to(list, kind),
              },
            ]
          : []),
      ];
    }
  );
  return (
    <>
      <HomePage
        testId="today"
        isLoading={load.isLoading && data === null}
        error={load.error}
        onRetry={load.reload}
        primaryAction={{
          label: "Yeni üretim emri",
          icon: <ClipboardPlus />,
          isWrite: true,
          onClick: () =>
            newWorkOrder(steps, (id) =>
              navigation.navigate({ view: "work-order", id })
            ),
        }}
        tiles={data === null ? [] : tiles}
        nextUpTitle="Bekleyenler"
        nextUp={data === null ? [] : nextUp}
        emptyNextUp={{
          text: "Bekleyen iş yok.",
          tip: "Geciken işler, karantinadaki lotlar ve kararı bekleyenler burada görünür.",
        }}
      />
      {steps.dialog}
    </>
  );
};

export { TodayPage };
