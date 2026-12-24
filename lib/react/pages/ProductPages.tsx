import { today } from "@handijitcom/date";
import {
  useEngine,
  useLoad,
  useVatRateHint,
} from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  ListPage,
  PatternState,
  RecordPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { vatText } from "@handijitcom/domain-product";
import type { ProductVat } from "@handijitcom/domain-product";
import {
  labelOf,
  PRODUCT_TYPE_OPTIONS,
  RECIPE_STATE_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { formatNumber, formatPercent } from "@handijitcom/ui";
import type { CSSProperties, FC, ReactElement } from "react";
import { useState } from "react";

import { dispose, giveBack } from "../goods";
import {
  Badge,
  day,
  Fact,
  Facts,
  loadingRecord,
  NONE,
  ONE,
  price,
  quantity,
  statusOf,
  useRun,
} from "../kit";
import type { Page, Row } from "../kit";
import { RecordList } from "../list";
import { Movements } from "../movements";
import { PapersCard } from "../papers";
import {
  act,
  col,
  FIXED,
  Lines,
  Link,
  MONEY,
  NUMERIC,
  Related,
  RowButton,
  useListTabs,
  useTab,
} from "../parts";
import { RowsTable } from "../rows-table";
import type { Route } from "../routes";
import { ProductRules } from "../rules";
import { useRecord, useSteps } from "../steps";
import type { Steps } from "../steps";
import { useNewWorkOrder } from "./WorkOrderPages";
import type { Cost } from "./WorkOrderPages";

const ofType = (id: string, label: string, type: string) => ({
  id,
  label,
  record: "catalog.product",
  filters: { type: [type], active: true },
});

/** The rate a product is sold with now, and whose it is. */
const vatOf = (row: Row | undefined): ProductVat | undefined =>
  (row?.["vat"] as { readonly sale: ProductVat } | undefined)?.sale;

/** A product's form: its VAT rate is seldom asked, and an empty one says what it takes. */
const useProductForm = (vat?: ProductVat) => {
  const hint = useVatRateHint(vat);
  return {
    record: "product",
    size: "standard",
    more: ["vat_rate"],
    ...(hint === undefined ? {} : { hints: { vat_rate: hint } }),
  } as const;
};

/** Ürünler ve reçeteler: what is made, what it is made of, and the rules its cost follows. */
const ProductsPage: FC<{
  readonly tab?: string;
  readonly filters?: Readonly<Record<string, unknown>>;
}> = ({ filters, tab }) => {
  const navigation = useNavigation<Route>();
  const steps = useSteps(() => undefined);
  const run = useRun();
  const form = useProductForm();
  const [round, setRound] = useState(0);
  const {
    current,
    filters: fixed,
    frame,
  } = useListTabs({
    view: "products",
    title: "Ürünler ve reçeteler",
    tab,
    items: [
      ofType("finished", "Mamuller", "finished"),
      ofType("semi", "Yarı mamuller", "semi"),
      ofType("raw", "Hammaddeler", "raw"),
      { id: "all", label: "Tümü", record: "catalog.product" },
      { id: "rules", label: "Kurallar" },
    ],
  });
  if (current === "rules")
    return <ListPage {...frame} panel={<ProductRules />} />;
  return (
    <RecordList
      key={`${current}${String(round)}`}
      frame={{
        ...frame,
        moreActions: [
          {
            id: "costs",
            label: "Standart maliyetleri yenile",
            isWrite: true,
            onSelect: () =>
              void run("costing.standard.recompute", undefined, {
                done: "Standart maliyetler yenilendi.",
              }).then(() => setRound((before) => before + 1)),
          },
        ],
      }}
      record="product"
      label="Ürünler"
      fixed={fixed}
      filters={filters}
      columns={[
        "code",
        "name",
        ...(current === "all" ? ["type"] : []),
        {
          key: "on_hand",
          label: "Stokta",
          isNumeric: true,
          render: ({ on_hand: there, unit }: Row) =>
            quantity(there as number, unit),
        },
        current === "raw" ? "purchase_price" : "standard_cost",
        {
          key: "state",
          label: "Durum",
          isAlwaysVisible: true,
          render: ({ active, is_critical: isCritical }: Row) =>
            active === false ? (
              <Badge label="Etkin değil" tone="neutral" />
            ) : isCritical === true ? (
              <Badge label="Kritik" tone="danger" />
            ) : (
              NONE
            ),
        },
      ]}
      placeholder="Ürün adı, kodu ya da barkodu"
      empty={{
        title: "Ürün yok.",
        description:
          "Ürünü ekleyin, sonra reçetesini yazın. Listeniz varsa Ayarlar › İçe ve dışa aktarma ile alın.",
      }}
      add={{
        label: "Yeni ürün",
        isWrite: true,
        onClick: () =>
          steps.record({
            ...form,
            title: "Yeni ürün",
            initial: current === "all" ? {} : { type: current },
            onSaved: ({ id }) => navigation.navigate({ view: "product", id }),
          }),
      }}
      onOpen={({ id }) => navigation.navigate({ view: "product", id })}
    >
      {() => steps.dialog}
    </RecordList>
  );
};

type Component = {
  readonly product: string;
  readonly quantity: number;
  readonly unit: string | null;
  readonly scrap: number | null;
  readonly operation: number | null;
};
type RecipeStep = {
  readonly name: string;
  readonly workcenter: string;
  readonly setup_minutes: number | null;
  readonly unit_seconds: number | null;
};
type Node = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly level: number;
  readonly quantity: number;
};
type Exploded = {
  readonly nodes: readonly Node[];
};

/** Each entry with where it stands, as a table's rows are told apart. */
const numbered = <Each extends object>(
  rows: readonly Each[]
): readonly (Each & { readonly at: number })[] =>
  rows.map((row, index) => ({ ...row, at: index + 1 }));

const RECIPE_FORM = { record: "recipe", size: "document" } as const;

/** Reçete: the revision on view, its components and the whole tree under it. */
const RecipeTab = ({
  chosen,
  onChosen,
  product,
  reload,
  revisions,
  steps,
}: {
  readonly product: Row;
  readonly revisions: readonly Row[];
  readonly chosen: Row | undefined;
  readonly onChosen: (id: string) => void;
  readonly steps: Steps;
  readonly reload: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const names = useLoad(async () => {
    if (chosen === undefined) return null;
    const [recipe, exploded] = await Promise.all([
      call<Row>("bom.bom:get", chosen.id),
      call<Exploded>("bom.explode", {
        recipe: chosen.id,
        quantity: ONE,
      }),
    ]);
    const components = recipe["components"] as readonly Component[];
    const cards = await Promise.all(
      [...new Set(components.map((each) => each.product))].map((id) =>
        call<Row>("catalog.product:get", id)
      )
    );
    return {
      recipe,
      components,
      nodes: exploded.nodes,
      cards: new Map(cards.map((card) => [card.id, card])),
    };
  }, [chosen?.id, chosen?.version]);
  const { data } = names;
  /** A revision in force is final: its change is a new revision. */
  const isOpen = chosen?.["state"] === "draft";
  return (
    <PatternState
      isLoading={names.isLoading && data === null}
      error={names.error}
      onRetry={names.reload}
    >
      {data === null || chosen === undefined ? (
        <Lines<Row>
          title="Reçete"
          rows={[]}
          keyOf={({ id }) => id}
          empty="Bu ürünün reçetesi yok. Reçete yaz ile bileşenlerini ve operasyonlarını girin."
          columns={[]}
        />
      ) : (
        <>
          {isOpen ? (
            <RowsTable
              record="recipe"
              row={data.recipe}
              field="components"
              title={`Bileşenler · ${quantity(data.recipe["output_quantity"] as number, product["unit"])} için`}
              empty="Bileşen yok. Bileşen ekle ile başlayın."
              add="Bileşen ekle"
              blank={{
                product: null,
                quantity: null,
                unit: null,
                scrap: null,
                operation: null,
              }}
              missing={(line) =>
                line["product"] === null
                  ? "Bileşeni seçin."
                  : line["quantity"] === null
                    ? "Miktarı yazın."
                    : null
              }
              nameOf={(_key, id) =>
                data.cards.get(id)?.["name"] as string | undefined
              }
              onChanged={reload}
              columns={[
                col(
                  "product",
                  "Bileşen",
                  (line) => (
                    <Link
                      view="product"
                      id={line["product"]}
                      text={line["product__display"]}
                    />
                  ),
                  FIXED
                ),
                col(
                  "quantity",
                  "Miktar",
                  (line) =>
                    line["quantity"] === null
                      ? NONE
                      : quantity(line["quantity"] as number, ""),
                  { isNumeric: true, ...FIXED }
                ),
                col(
                  "unit",
                  "Birim",
                  (line) =>
                    (line["unit"] ??
                      data.cards.get(line["product"] as string)?.["unit"] ??
                      NONE) as string
                ),
                col(
                  "scrap",
                  "Fire",
                  (line) =>
                    formatPercent(((line["scrap"] ?? 0) as number) / 100),
                  { isNumeric: true }
                ),
                col(
                  "operation",
                  "Operasyon",
                  (line) =>
                    line["operation"] === null
                      ? NONE
                      : String(line["operation"]),
                  { isNumeric: true }
                ),
              ]}
            />
          ) : (
            <Lines<Component & { readonly at: number }>
              title={`Bileşenler · ${quantity(data.recipe["output_quantity"] as number, product["unit"])} için`}
              rows={numbered(data.components)}
              keyOf={({ at }) => String(at)}
              empty="Bileşen yok."
              columns={[
                col(
                  "name",
                  "Bileşen",
                  (line) => (
                    <Link
                      view="product"
                      id={line.product}
                      text={data.cards.get(line.product)?.["name"]}
                    />
                  ),
                  FIXED
                ),
                col(
                  "quantity",
                  "Miktar",
                  (line) =>
                    quantity(
                      line.quantity,
                      line.unit ?? data.cards.get(line.product)?.["unit"]
                    ),
                  NUMERIC
                ),
                col(
                  "scrap",
                  "Fire",
                  ({ scrap }) => formatPercent((scrap ?? 0) / 100),
                  NUMERIC
                ),
                col("operation", "Operasyon", ({ operation }) =>
                  operation === null ? NONE : String(operation)
                ),
              ]}
            />
          )}
          <Lines<Node & { readonly at: number }>
            title={`Ağaç · 1 ${product["unit"] as string} için`}
            rows={numbered(data.nodes)}
            keyOf={({ at }) => String(at)}
            empty="Bileşen yok."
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
                "quantity",
                "Fireyle gereken",
                (node) => quantity(node.quantity, node.unit),
                NUMERIC
              ),
            ]}
          />
        </>
      )}
      <Lines<Row>
        title="Sürümler"
        rows={revisions}
        keyOf={({ id }) => id}
        empty="Henüz sürüm yok."
        onOpen={({ id }) => onChosen(id)}
        columns={[
          col(
            "revision",
            "Sürüm",
            (row) =>
              `${String(row["revision"])}${row.id === chosen?.id ? " (görünen)" : ""}`,
            FIXED
          ),
          col("valid", "Yürürlük", (row) => day(row["valid_from"])),
          col(
            "components",
            "Bileşen",
            (row) => formatNumber(row["component_count"] as number),
            NUMERIC
          ),
          col(
            "operations",
            "Operasyon",
            (row) => formatNumber(row["operation_count"] as number),
            NUMERIC
          ),
          col("state", "Durum", (row) => (
            <Badge
              {...statusOf(
                "recipe",
                RECIPE_STATE_OPTIONS,
                row["state"] as string
              )}
            />
          )),
          col("actions", "İşlem", (row) =>
            row["state"] === "draft" ? (
              <span className="mfg-row__actions">
                <RowButton
                  onClick={() =>
                    void steps.go({
                      channel: "bom.bom.activate",
                      input: { id: row.id, version: row.version },
                      done: "Reçete yürürlüğe alındı.",
                      canUndo: true,
                    })
                  }
                >
                  Yürürlüğe al
                </RowButton>
                <RowButton
                  onClick={() =>
                    void call<Row>("bom.bom:get", row.id).then((whole) =>
                      steps.record({
                        ...RECIPE_FORM,
                        title: "Reçeteyi düzenle",
                        row: whole,
                        onSaved: reload,
                      })
                    )
                  }
                >
                  Düzenle
                </RowButton>
                <RowButton
                  onClick={() =>
                    void steps.go({
                      channel: "bom.bom:remove",
                      input: { id: row.id, version: row.version },
                      done: "Reçete sürümü silindi.",
                      canUndo: true,
                    })
                  }
                >
                  Sil
                </RowButton>
              </span>
            ) : null
          ),
        ]}
      />
    </PatternState>
  );
};

/** The operations of the revision on view. */
const OperationsTab = ({
  chosen,
  reload,
}: {
  readonly chosen: Row | undefined;
  readonly reload: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(async () => {
    if (chosen === undefined) return null;
    const [recipe, stations] = await Promise.all([
      call<Row>("bom.bom:get", chosen.id),
      call<Page<Row>>("bom.workcenter:list", { limit: 1_000 }),
    ]);
    return {
      recipe,
      operations: recipe["operations"] as readonly RecipeStep[],
      stations: new Map(
        stations.rows.map(({ id, name }) => [id, name as string])
      ),
    };
  }, [chosen?.id, chosen?.version]);
  const recipe = load.data?.recipe;
  return (
    <PatternState
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
    >
      {recipe !== undefined && recipe["state"] === "draft" ? (
        <RowsTable
          record="recipe"
          row={recipe}
          field="operations"
          title="Operasyonlar"
          empty="Reçetede operasyon yok. Operasyon ekle ile başlayın."
          add="Operasyon ekle"
          blank={{
            name: null,
            workcenter: null,
            setup_minutes: null,
            unit_seconds: null,
          }}
          missing={(line) =>
            line["name"] === null || line["name"] === ""
              ? "Operasyonun adını yazın."
              : line["workcenter"] === null
                ? "İstasyonu seçin."
                : null
          }
          nameOf={(_key, id) => load.data?.stations.get(id)}
          onChanged={reload}
          columns={[
            col(
              "at",
              "Sıra",
              ({ id }) => (id === "-1" ? NONE : String(Number(id) + 1)),
              { ...NUMERIC, ...FIXED }
            ),
            col(
              "name",
              "Operasyon",
              (line) => (line["name"] ?? NONE) as string,
              FIXED
            ),
            col(
              "workcenter",
              "İstasyon",
              (line) => (line["workcenter__display"] ?? NONE) as string
            ),
            col(
              "setup_minutes",
              "Hazırlık (dk)",
              (line) => formatNumber((line["setup_minutes"] ?? 0) as number),
              { isNumeric: true }
            ),
            col(
              "unit_seconds",
              "Birim süre (sn)",
              (line) => formatNumber((line["unit_seconds"] ?? 0) as number),
              { isNumeric: true }
            ),
          ]}
        />
      ) : (
        <Lines<RecipeStep & { readonly at: number }>
          title="Operasyonlar"
          rows={numbered(load.data?.operations ?? [])}
          keyOf={({ at }) => String(at)}
          empty="Reçetede operasyon yok."
          columns={[
            col("at", "Sıra", ({ at }) => String(at), { ...NUMERIC, ...FIXED }),
            col("name", "Operasyon", ({ name }) => name, FIXED),
            col(
              "station",
              "İstasyon",
              ({ workcenter }) =>
                (load.data?.stations.get(workcenter) ?? NONE) as string
            ),
            col(
              "setup",
              "Hazırlık",
              ({ setup_minutes: minutes }) =>
                `${formatNumber(minutes ?? 0)} dk`,
              NUMERIC
            ),
            col(
              "unit",
              "Birim süre",
              ({ unit_seconds: seconds }) => `${formatNumber(seconds ?? 0)} sn`,
              NUMERIC
            ),
          ]}
        />
      )}
    </PatternState>
  );
};

type ProductCost = {
  readonly price: number;
  readonly standard: Cost | null;
  readonly lastOrder:
    | (Readonly<Record<"actual" | "difference" | "standard", Cost>> & {
        readonly id: string;
        readonly code: string;
        readonly good: number;
        readonly unit: number | null;
      })
    | null;
};
const COST_LINES = [
  { id: "material", label: "Malzeme" },
  { id: "conversion", label: "İşçilik ve makine" },
  { id: "overhead", label: "Genel gider" },
  { id: "total", label: "Toplam" },
] as const;

/** Maliyet: what one should cost, and what the last order's really did. */
const CostTab = ({ product }: { readonly product: Row }): ReactElement => {
  const { call } = useEngine();
  const load = useLoad(
    () => call<ProductCost>("costing.product", { product: product.id }),
    [product.id, product.version]
  );
  const { data } = load;
  const last = data?.lastOrder ?? null;
  return (
    <PatternState
      isLoading={load.isLoading && data === null}
      error={load.error}
      onRetry={load.reload}
    >
      <Lines<(typeof COST_LINES)[number]>
        title={`Standart maliyet · 1 ${product["unit"] as string} (KDV hariç)`}
        rows={(data?.standard ?? null) === null ? [] : COST_LINES}
        keyOf={({ id }) => id}
        empty={
          data === null
            ? ""
            : `Yürürlükte reçetesi yok; maliyeti ${price(data.price)} fiyatından bulunur.`
        }
        columns={[
          col("label", "Kalem", ({ label }) => label, FIXED),
          col("standard", "Tutar", ({ id }) => price(data?.standard?.[id]), {
            ...MONEY,
            ...FIXED,
          }),
        ]}
      />
      {last === null ? (
        <Lines<Row>
          title="Son üretim emri"
          rows={[]}
          keyOf={({ id }) => id}
          empty="Tamamlanan üretim emri yok."
          columns={[]}
        />
      ) : (
        <Lines<(typeof COST_LINES)[number]>
          title={`Son üretim emri · ${last.code}`}
          toolbar={<Link view="work-order" id={last.id} text="Emri aç" />}
          rows={COST_LINES}
          keyOf={({ id }) => id}
          empty=""
          columns={[
            col("label", "Kalem", ({ label }) => label, FIXED),
            col(
              "standard",
              "Standart",
              ({ id }) => price(last.standard[id]),
              MONEY
            ),
            col(
              "actual",
              "Gerçekleşen",
              ({ id }) => price(last.actual[id]),
              MONEY
            ),
            col("difference", "Fark", ({ id }) => price(last.difference[id]), {
              ...MONEY,
              ...FIXED,
            }),
          ]}
          footer={
            last.unit === null
              ? "Sağlam ürün çıkmadı."
              : `${quantity(last.good, product["unit"])} sağlam, birim maliyet ${price(last.unit)}`
          }
        />
      )}
    </PatternState>
  );
};

/** Ürün: its card, its recipe, how it is made, what it costs and what there is of it. */
const ProductPage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const navigation = useNavigation<Route>();
  const { call, has } = useEngine();
  const tabs = useTab(tab);
  const [revision, setRevision] = useState<string | null>(null);
  const load = useRecord("product", id, async () => {
    const { rows } = await call<Page<Row>>("bom.bom:list", {
      filters: { product: [id] },
      limit: 200,
    });
    return rows;
  });
  const steps = useSteps(load.reload);
  const newWorkOrder = useNewWorkOrder(steps);
  const form = useProductForm(vatOf(load.data?.row));
  const back = {
    label: "Ürünler",
    onClick: () => navigation.navigate({ view: "products" }),
  };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Ürün", back, load })} />;
  const { detail: revisions, row } = load.data;
  const code = row["code"] as string;
  const name = row["name"] as string;
  const type = row["type"] as string;
  const there = row["on_hand"] as number;
  const isMade = type === "finished" || type === "semi";
  const isTracked = row["lot_tracked"] === true;
  const current = revisions.find(({ state }) => state === "current");
  const draft = revisions.find(({ state }) => state === "draft");
  const chosen =
    revisions.find((each) => each.id === revision) ??
    current ??
    draft ??
    revisions[0];
  const writeRecipe = (): void =>
    steps.record({
      ...RECIPE_FORM,
      title: `${name} reçetesi`,
      initial: { product: id, valid_from: today() },
      onSaved: (saved) => {
        setRevision(saved.id);
        load.reload();
      },
    });
  /** A revision that was used never changes: the next one starts from it. */
  const reviseRecipe = (from: string): void =>
    void steps.go({
      channel: "bom.bom.newRevision",
      input: { id: from },
      done: "Yeni sürüm taslağı açıldı.",
      canUndo: true,
      then: ({ id: opened }: Row) => {
        setRevision(opened);
        load.reload();
        void call<Row>("bom.bom:get", opened).then((whole) =>
          steps.record({
            ...RECIPE_FORM,
            title: "Yeni sürümü düzenle",
            row: whole,
          })
        );
      },
    });
  const goods = { product: id, lot: null, there, unit: row["unit"] as string };
  return (
    <>
      <RecordPage
        testId="product"
        title={`${code} · ${name}`}
        reference={code}
        status={
          row["active"] === false
            ? { label: "Etkin değil", tone: "neutral" }
            : row["is_critical"] === true
              ? { label: "Kritik", tone: "danger" }
              : { label: labelOf(PRODUCT_TYPE_OPTIONS, type), tone: "neutral" }
        }
        meta={`Stokta ${quantity(there, row["unit"])}`}
        back={back}
        {...(!isMade
          ? {}
          : current !== undefined
            ? {
                nextStep: {
                  label: "Üretim emri aç ve başlat",
                  isWrite: true,
                  onClick: () =>
                    newWorkOrder(
                      (order) =>
                        navigation.navigate({ view: "work-order", id: order }),
                      { product: id }
                    ),
                },
              }
            : draft !== undefined
              ? {
                  nextStep: {
                    label: "Reçeteyi yürürlüğe al",
                    isWrite: true,
                    onClick: () =>
                      void steps.go({
                        channel: "bom.bom.activate",
                        input: { id: draft.id, version: draft.version },
                        done: "Reçete yürürlüğe alındı.",
                        canUndo: true,
                      }),
                  },
                }
              : {
                  nextStep: {
                    label: "Reçete yaz",
                    isWrite: true,
                    onClick: writeRecipe,
                  },
                })}
        actions={[
          act("edit", "Düzenle", () =>
            steps.record({
              ...form,
              title: `${code} düzenle`,
              row,
            })
          ),
          ...(chosen === undefined
            ? []
            : [
                act("revise", "Reçetenin yeni sürümü", () =>
                  reviseRecipe(chosen.id)
                ),
              ]),
          ...(there > 0 && !isTracked
            ? [
                act("return", "Tedarikçiye iade et", () =>
                  giveBack(steps, navigation.navigate, { goods })
                ),
                act("dispose", "İmha et", () => dispose(steps, goods), {
                  isDanger: true,
                }),
              ]
            : []),
          act(
            "remove",
            "Sil",
            () =>
              void steps.go({
                channel: "catalog.product:remove",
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
            frame: "cards",
            content: (
              <>
                <ContentCard>
                  <Facts
                    record="product"
                    row={row}
                    fields={[
                      "type",
                      "unit",
                      "barcode",
                      "critical",
                      "purchase_price",
                      "sale_price",
                      "standard_cost",
                      "lot_tracked",
                      ...(isTracked ? ["expiry_kind"] : []),
                      ...(row["second_unit"] === null
                        ? []
                        : ["second_unit", "second_factor"]),
                    ]}
                  >
                    <Fact
                      label="KDV oranı"
                      value={vatText(vatOf(row) as ProductVat)}
                    />
                  </Facts>
                </ContentCard>
                {has("attachments") ? (
                  <PapersCard
                    of="product"
                    id={id}
                    title="Teknik resimler ve belgeler"
                  />
                ) : null}
              </>
            ),
          },
          ...(isMade || chosen !== undefined
            ? [
                {
                  id: "recipe",
                  label: "Reçete",
                  frame: "cards" as const,
                  content: (
                    <RecipeTab
                      product={row}
                      revisions={revisions}
                      chosen={chosen}
                      onChosen={setRevision}
                      steps={steps}
                      reload={load.reload}
                    />
                  ),
                },
                {
                  id: "operations",
                  label: "Operasyonlar",
                  frame: "cards" as const,
                  content: (
                    <OperationsTab chosen={chosen} reload={load.reload} />
                  ),
                },
                {
                  id: "cost",
                  label: "Maliyet",
                  frame: "cards" as const,
                  content: <CostTab product={row} />,
                },
              ]
            : []),
          {
            id: "stock",
            label: "Stok",
            frame: "cards",
            content: (
              <>
                {isTracked ? (
                  <Related
                    record="lot"
                    title="Lotlar"
                    filters={{
                      product: [id],
                      state: ["quarantine", "released", "blocked"],
                    }}
                    columns={[
                      "lot_no",
                      "quantity",
                      "came_on",
                      "expires_on",
                      "state",
                    ]}
                    empty="Stokta lot yok."
                  />
                ) : null}
                <Movements of={{ product: id }} />
              </>
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export { ProductPage, ProductsPage };
