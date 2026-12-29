import { sayError, useEngine } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  RecordPage,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { PACKAGE_STATUS_OPTIONS } from "@handijitcom/engine-manufacturing-and-erp";
import { numberCell } from "@handijitcom/ui/table-cells";
import type { FC } from "react";

import { LabelsDialog } from "../goods";
import {
  Facts,
  loadingRecord,
  ONE,
  quantity,
  statusOf,
  useWrite,
  refusal,
} from "../kit";
import type { Row } from "../kit";
import {
  act,
  actions,
  col,
  FIXED,
  Lines,
  Link,
  NUMERIC,
  RowButton,
  useTab,
} from "../parts";
import type { Route } from "../routes";
import { ScanBox } from "../scan";
import { useRecord, useSteps } from "../steps";
import { lotState, SentTable } from "./LotPage";
import type { Sent } from "./LotPage";

type Line = {
  readonly id: string;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly quantity: number;
};
type Contents = {
  readonly lines: readonly Line[];
  readonly boxes: readonly Row[];
};

/** Koli: filled by reading its goods, closed, labelled and shipped by its own code. */
const PackagePage: FC<{ readonly id: string; readonly tab?: string }> = ({
  id,
  tab,
}) => {
  const tabs = useTab(tab);
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const write = useWrite();
  const load = useRecord("package", id, () =>
    call<Contents>("trace.package.detail", { package: id })
  );
  const steps = useSteps(load.reload);
  const list: Route = { view: "stock", tab: "packages" };
  const back = { label: "Koliler", onClick: () => navigation.navigate(list) };
  if (load.data === null)
    return <RecordPage {...loadingRecord({ title: "Koli", back, load })} />;
  const {
    detail: { boxes, lines },
    row,
  } = load.data;
  const code = row["code"] as string;
  const status = row["status"] as string;
  const isPallet = row["kind"] === "pallet";
  const isOpen = status === "open";
  const kind = isPallet ? "Palet" : "Koli";
  const labels = (): void =>
    steps.show(
      <LabelsDialog kind="package" ids={[id]} onClose={steps.close} />
    );
  /** One more of what is read; a box put on the pallet. */
  const read = async (text: string): Promise<string> => {
    const found = await call<{
      readonly kind: string;
      readonly id: string;
    } | null>("shell.scan.route", { code: text });
    if (found?.kind === "package") {
      if (!isPallet) throw refusal("Koli yalnız palete konur.");
      const box = await call<Row>("trace.package:get", found.id);
      const moved = await call<Row>("trace.package:save", {
        id: box.id,
        version: box.version,
        parent: id,
      });
      load.reload();
      return `${moved["code"] as string} palete kondu.`;
    }
    await call("trace.package.scanIn", {
      package: id,
      code: text,
      quantity: ONE,
    });
    load.reload();
    return `${text} eklendi. Birden çoksa miktarını değiştirin.`;
  };
  const quantityCell = numberCell<Line>({
    value: (line) => line.quantity,
    scaleDigits: 4,
    onSave: async (line, value) => {
      if (value === null || value <= 0) return "Miktarı yazın.";
      try {
        await write(
          "trace.package.setQuantity",
          { line: line.id, quantity: value },
          { done: "Miktar değişti.", onUndone: load.reload }
        );
        load.reload();
        return null;
      } catch (error) {
        return sayError(error);
      }
    },
  });
  const add = (line?: Line): void =>
    steps.form({
      channel: "trace.package.scanIn",
      title: line === undefined ? "Ürün ekle" : `${line.name} ekle`,
      submitLabel: "Ekle",
      done: "Koliye eklendi.",
      canUndo: true,
      fields: {
        product: {
          kind: "ref",
          label: "Ürün",
          record: "product",
          display: "name",
          table: "product_product",
          required: true,
        },
        lot: {
          kind: "ref",
          label: "Lot",
          record: "lot",
          display: "lot_no",
          table: "stock_lot",
          filters: { state: ["released"] },
          help: "Lotla izlenen üründe seçin.",
        },
        quantity: {
          kind: "number",
          label: "Miktar",
          scale: "qty4",
          required: true,
          min: 1,
        },
      },
      initial:
        line === undefined ? {} : { product: line.product, lot: line.lot },
      input: (values) => ({ ...values, package: id }),
    });
  return (
    <>
      <RecordPage
        {...tabs}
        testId="package"
        title={`${kind} ${code}`}
        reference={code}
        status={statusOf("package", PACKAGE_STATUS_OPTIONS, status)}
        back={back}
        {...(isOpen && lines.length + boxes.length > 0
          ? {
              nextStep: {
                label: "Kapat",
                isWrite: true,
                onClick: () =>
                  steps.go({
                    channel: "trace.package.close",
                    input: { package: id },
                    done: `${code} kapatıldı.`,
                    canUndo: true,
                  }),
              },
            }
          : status === "closed"
            ? {
                nextStep: {
                  label: "Sevk et",
                  isWrite: true,
                  onClick: () =>
                    navigation.navigate({ view: "new-shipment", box: id }),
                },
              }
            : {})}
        {...(isOpen
          ? { secondaryActions: [act("add", "Ürün ekle", () => add())] }
          : {
              secondaryActions: [
                act("labels", "Etiket bas", labels, { isWrite: false }),
              ],
            })}
        actions={[
          ...(isOpen
            ? [
                act("edit", "Düzenle", () =>
                  steps.record({
                    record: "package",
                    title: `${kind} ${code}`,
                    row,
                  })
                ),
                act(
                  "remove",
                  "Sil",
                  () =>
                    steps.go({
                      channel: "trace.package:remove",
                      input: { id, version: row.version },
                      done: `${code} silindi.`,
                      undoneTo: { view: "package", id },
                      then: () => navigation.replace(list),
                    }),
                  { isDanger: true }
                ),
              ]
            : []),
          ...(status === "closed"
            ? [
                act("reopen", "Yeniden aç", () =>
                  steps.go({
                    channel: "trace.package.reopen",
                    input: { package: id },
                    done: `${code} yeniden açıldı.`,
                    canUndo: true,
                  })
                ),
              ]
            : []),
        ]}
        tabs={[
          {
            id: "contents",
            label: "İçerik",
            frame: "cards",
            content: (
              <>
                {isOpen ? (
                  <ContentCard>
                    {" "}
                    <ScanBox
                      label={
                        isPallet
                          ? "Koli, lot ya da ürün okutun"
                          : "Lot ya da ürün okutun"
                      }
                      onCode={read}
                    />
                  </ContentCard>
                ) : null}
                {isPallet ? (
                  <Lines<Row>
                    title="Paletteki koliler"
                    rows={boxes}
                    keyOf={(box) => box.id}
                    empty="Palette koli yok."
                    onOpen={(box) =>
                      navigation.navigate({ view: "package", id: box.id })
                    }
                    columns={[
                      col(
                        "code",
                        "Koli",
                        (box) => (
                          <Link view="package" id={box.id} text={box["code"]} />
                        ),
                        FIXED
                      ),
                      col(
                        "contents",
                        "İçerik",
                        (box) => (box["contents"] ?? "Boş") as string
                      ),
                    ]}
                  />
                ) : null}
                <Lines<Line>
                  title="Ürünler"
                  rows={lines}
                  keyOf={(line) => line.id}
                  empty={
                    isOpen
                      ? "Henüz ürün yok; okutun ya da Ürün ekle ile seçin."
                      : "Ürün yok."
                  }
                  columns={[
                    col(
                      "name",
                      "Ürün",
                      ({ name, product }) => (
                        <Link view="product" id={product} text={name} />
                      ),
                      FIXED
                    ),
                    col("lot", "Lot", ({ lot, lotNo }) => (
                      <Link view="lot" id={lot} text={lotNo} />
                    )),
                    col(
                      "quantity",
                      "Miktar",
                      (line) => quantity(line.quantity, line.unit),
                      {
                        isNumeric: true,
                        ...FIXED,
                        ...(isOpen
                          ? { edit: quantityCell }
                          : { readOnly: "final" as const }),
                      }
                    ),
                    ...(isOpen
                      ? [
                          actions<Line>((line) => (
                            <>
                              <RowButton onClick={() => add(line)}>
                                Miktar ekle
                              </RowButton>
                              <RowButton
                                onClick={() =>
                                  steps.go({
                                    channel: "trace.package.removeLine",
                                    input: { line: line.id },
                                    done: "Koliden çıkarıldı.",
                                    canUndo: true,
                                  })
                                }
                              >
                                Çıkar
                              </RowButton>
                            </>
                          )),
                        ]
                      : []),
                  ]}
                />
              </>
            ),
          },
          {
            id: "summary",
            label: "Özet",
            content: (
              <Facts
                record="package"
                row={row}
                fields={["code", "kind", "status", "shipment_number"]}
              />
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

type Reach = {
  readonly lots: readonly {
    readonly id: string;
    readonly lotNo: string;
    readonly state: string;
    readonly product: string;
    readonly name: string;
    readonly unit: string;
    readonly quantity: number;
  }[];
  readonly shipments: readonly Sent[];
};

/** Geri çağırma: every lot the goods went into, who got them, and what was done about it. */
const RecallPage: FC<{ readonly id: string }> = ({ id }) => {
  const navigation = useNavigation<Route>();
  const { call } = useEngine();
  const load = useRecord("recall", id, () =>
    call<Reach>("trace.recall.detail", { recall: id })
  );
  const steps = useSteps(load.reload);
  const back = {
    label: "Geri çağırmalar",
    onClick: () => navigation.navigate({ view: "stock", tab: "recalls" }),
  };
  if (load.data === null)
    return (
      <RecordPage {...loadingRecord({ title: "Geri çağırma", back, load })} />
    );
  const {
    detail: { lots, shipments },
    row,
  } = load.data;
  const code = row["code"] as string;
  const isOpen = row["is_open"] === true;
  const loose = lots.filter(({ state }) => state !== "blocked").length;
  const close = (): void =>
    steps.form({
      channel: "trace.recall.close",
      title: "Geri çağırmayı kapat",
      submitLabel: "Kapat",
      done: "Geri çağırma kapatıldı.",
      canUndo: true,
      fields: {
        resolution: {
          kind: "text",
          label: "Ne yapıldı",
          required: true,
          multiline: true,
          maxLength: 1_000,
        },
      },
      input: (values) => ({ ...values, recall: id }),
    });
  const customers = new Set(shipments.map(({ contact }) => contact)).size;
  return (
    <>
      <RecordPage
        testId="recall"
        title={`${code} · ${row["lot_no"] as string}`}
        reference={code}
        status={
          isOpen
            ? { label: "Açık", tone: "danger" }
            : { label: "Kapatıldı", tone: "neutral" }
        }
        meta={`${String(lots.length)} lot, ${String(customers)} müşteri`}
        back={back}
        {...(!isOpen
          ? {}
          : loose > 0
            ? {
                nextStep: {
                  label: "Lotları bloke et",
                  isWrite: true,
                  onClick: () =>
                    steps.go({
                      channel: "trace.recall.blockAll",
                      input: { recall: id },
                      done: `${String(loose)} lot bloke edildi.`,
                    }),
                },
              }
            : { nextStep: { label: "Kapat", isWrite: true, onClick: close } })}
        actions={isOpen && loose > 0 ? [act("close", "Kapat", close)] : []}
        tabs={[
          {
            id: "summary",
            label: "Özet",
            frame: "cards",
            content: (
              <>
                <Facts
                  record="recall"
                  row={row}
                  fields={[
                    "lot_no",
                    "product_name",
                    "opened_at",
                    "closed_at",
                    "reason",
                    "resolution",
                  ]}
                  links={{
                    lot_no: () =>
                      navigation.navigate({
                        view: "lot",
                        id: row["lot"] as string,
                      }),
                  }}
                />
                <SentTable shipments={shipments} />
                <Lines<Reach["lots"][number]>
                  title="Etkilenen lotlar"
                  rows={lots}
                  keyOf={(lot) => lot.id}
                  empty="Etkilenen lot yok."
                  onOpen={(lot) =>
                    navigation.navigate({ view: "lot", id: lot.id })
                  }
                  columns={[
                    col(
                      "lot",
                      "Lot",
                      ({ id: lot, lotNo }) => (
                        <Link view="lot" id={lot} text={lotNo} />
                      ),
                      FIXED
                    ),
                    col("name", "Ürün", ({ name }) => name),
                    col(
                      "quantity",
                      "Stokta",
                      (lot) => quantity(lot.quantity, lot.unit),
                      NUMERIC
                    ),
                    col(
                      "state",
                      "Durum",
                      ({ state }) => lotState(state),
                      FIXED
                    ),
                  ]}
                />
              </>
            ),
          },
        ]}
      />
      {steps.dialog}
    </>
  );
};

export { PackagePage, RecallPage };
