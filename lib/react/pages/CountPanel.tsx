import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import {
  ContentCard,
  LeaveQuestion,
  PatternState,
  useTabState,
  WriteButton,
} from "@handijitcom/app-kit/react";
import { Input, Field, ScaledInput, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import {
  NONE,
  quantity,
  RecordPicker,
  refusal,
  useQuestion,
  useRun,
  without,
} from "../kit";
import { col, FIXED, Lines, NUMERIC, openField } from "../parts";
import { ScanBox } from "../scan";

type Counted = {
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly quantity: number;
};
const keyOf = ({ lot, product }: Counted): string => `${product}|${lot ?? ""}`;
type Scanned = { readonly kind: string; readonly id: string } | null;

/** Sayım: what a warehouse should hold beside what was counted; only what is typed is put right. */
const CountPanel = (): ReactElement => {
  const { call } = useEngine();
  const run = useRun();
  const [warehouse, setWarehouse] = useState<string | null>(null);
  const [typed, setTyped] = useState<Readonly<Record<string, number>>>({});
  // Found by its label beside the sheet, in the warehouse it was read in.
  const [added, setAdded] = useState<
    readonly (Counted & { readonly warehouse: string | null })[]
  >([]);
  const [note, setNote] = useState("");
  const [search, setSearch] = useTabState("search", "");
  const load = useLoad(
    async () => ({
      warehouse,
      lines:
        warehouse === null
          ? []
          : await call<readonly Counted[]>("stock.count.sheet", { warehouse }),
    }),
    [warehouse]
  );
  // The last warehouse's sheet stays with the load meanwhile: nothing is counted on it.
  const read = load.data?.warehouse === warehouse ? load.data.lines : null;
  const sheet = [
    ...added.filter((line) => line.warehouse === warehouse),
    ...(read ?? []),
  ];
  const isDirty = Object.keys(typed).length > 0;
  const { ask, question } = useQuestion();
  const clear = (): void => {
    setTyped({});
    setAdded([]);
    setNote("");
  };
  const change = async (id: string | null): Promise<void> => {
    if (
      isDirty &&
      !(await ask(
        "Yazdığınız sayım kaydedilmedi, depo değişince silinir.",
        "Depoyu değiştir"
      ))
    )
      return;
    clear();
    setWarehouse(id);
  };
  const wanted = search.trim().toLocaleLowerCase("tr-TR");
  const rows = sheet.filter(({ code, lotNo, name }) =>
    `${code} ${name} ${lotNo ?? ""}`.toLocaleLowerCase("tr-TR").includes(wanted)
  );
  const scan = async (code: string): Promise<string> => {
    if (read === null)
      throw refusal("Deponun listesi okunuyor. Birazdan yeniden okutun.");
    const found = await call<Scanned>("shell.scan.route", { code });
    if (found === null || !["lot", "product"].includes(found.kind))
      throw refusal("Lot etiketini ya da ürünün barkodunu okutun.");
    const isLot = found.kind === "lot";
    const line = sheet.find(({ lot, product }) =>
      isLot ? lot === found.id : product === found.id && lot === null
    );
    if (line !== undefined) {
      setSearch(line.lotNo ?? line.code);
      return `${line.name}${line.lotNo === null ? "" : ` · ${line.lotNo}`}: sayılan miktarı yazın.`;
    }
    const lot = isLot
      ? await call<{
          readonly product: string;
          readonly lot_no: string;
        }>("stock.lot:get", found.id)
      : null;
    const card = await call<{
      readonly id: string;
      readonly code: string;
      readonly name: string;
      readonly unit: string;
      readonly lot_tracked: boolean;
    }>("catalog.product:get", lot?.product ?? found.id);
    if (card.lot_tracked && lot === null)
      throw refusal(`${card.name} lot lot sayılır, lotunun etiketini okutun.`);
    setAdded((before) => [
      {
        warehouse,
        product: card.id,
        code: card.code,
        name: card.name,
        unit: card.unit,
        lot: lot === null ? null : found.id,
        lotNo: lot?.lot_no ?? null,
        quantity: 0,
      },
      ...before,
    ]);
    setSearch(lot?.lot_no ?? card.code);
    return `${card.name} bu depoda kayıtlı değildi, listeye eklendi.`;
  };
  const save = async (): Promise<void> => {
    const lines = sheet.flatMap((line) => {
      const counted = typed[keyOf(line)];
      return counted === undefined
        ? []
        : [{ product: line.product, lot: line.lot, counted }];
    });
    const answer = await run<{
      readonly counted: number;
      readonly changed: number;
    }>("stock.count.post", { warehouse, note, lines });
    if (answer === undefined) return;
    toast.success(
      answer.changed === 0
        ? `${String(answer.counted)} satır sayıldı, fark yok.`
        : `${String(answer.counted)} satır sayıldı, ${String(answer.changed)} satırın stoğu düzeltildi.`
    );
    clear();
    setSearch("");
    load.reload();
  };
  return (
    <div className="mfg-cards">
      <LeaveQuestion isDirty={isDirty} />
      {question}
      <ContentCard>
        <div className="mfg-scan">
          <RecordPicker
            label="Sayılan depo"
            channel="stock.warehouse"
            value={warehouse}
            isRequired
            onChange={(id) => {
              if (id !== warehouse) void change(id);
            }}
          />
          {warehouse === null ? null : (
            <>
              <ScanBox label="Lot ya da ürün okutun" onCode={scan} />
              <Field label="Listede ara">
                {(control) => (
                  <Input
                    {...control}
                    value={search}
                    placeholder="Ürün, kod ya da lot no"
                    onChange={(event) => setSearch(event.target.value)}
                  />
                )}
              </Field>
            </>
          )}
        </div>
      </ContentCard>
      {warehouse === null ? null : (
        <PatternState
          isLoading={load.isLoading && read === null}
          error={load.error}
          onRetry={load.reload}
        >
          <Lines<Counted>
            title="Sayım listesi"
            rows={rows}
            keyOf={keyOf}
            empty={
              wanted === ""
                ? "Bu depoda kayıtlı ürün yok; bulduğunuzu okutun."
                : "Bu aramaya uyan satır yok."
            }
            columns={[
              col("name", "Ürün", ({ name }) => name, FIXED),
              col("lot", "Lot", ({ lotNo }) => lotNo ?? NONE, FIXED),
              col(
                "quantity",
                "Kayıtta",
                (line) => quantity(line.quantity, line.unit),
                NUMERIC
              ),
              col(
                "counted",
                "Sayılan",
                (line) => (
                  <ScaledInput
                    aria-label={`Sayılan (${line.unit}): ${line.lotNo ?? line.name}`}
                    value={typed[keyOf(line)] ?? null}
                    scaleDigits={4}
                    maxFractionDigits={4}
                    onChange={(value) =>
                      setTyped((before) =>
                        value === null
                          ? without(before, keyOf(line))
                          : { ...before, [keyOf(line)]: value }
                      )
                    }
                  />
                ),
                openField()
              ),
              col(
                "difference",
                "Fark",
                (line) => {
                  const counted = typed[keyOf(line)];
                  if (counted === undefined) return NONE;
                  const difference = counted - line.quantity;
                  return `${difference > 0 ? "+" : ""}${quantity(difference, line.unit)}`;
                },
                NUMERIC
              ),
            ]}
          />
          <ContentCard>
            {" "}
            <Field
              label="Not"
              hint="Miktarını yazmadığınız satırların stoğu olduğu gibi kalır."
            >
              {(control) => (
                <Input
                  {...control}
                  value={note}
                  maxLength={300}
                  onChange={(event) => setNote(event.target.value)}
                />
              )}
            </Field>
            <div className="mfg-row__actions">
              <WriteButton
                type="button"
                disabled={!isDirty}
                onClick={() => save()}
              >
                Sayımı kaydet
              </WriteButton>
            </div>
          </ContentCard>{" "}
        </PatternState>
      )}
    </div>
  );
};

export { CountPanel };
