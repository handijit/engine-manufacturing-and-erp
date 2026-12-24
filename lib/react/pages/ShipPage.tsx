import { today } from "@handijitcom/date";
import { useEngine, useLoad } from "@handijitcom/app-kit/program-react";
import { useLanding, useNavigation, Wizard } from "@handijitcom/app-kit/react";
import { Alert, FormGrid, toast } from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { useFields } from "../form";
import { CUSTOMERS, everyRow, RecordPicker, sayWarnings } from "../kit";
import type { Row } from "../kit";
import { actions, col, FIXED, Lines, RowButton } from "../parts";
import type { Route } from "../routes";
import { ScanBox } from "../scan";
import { shareOut } from "../share-out";
import type { Wanted } from "../share-out";
import { standOf, standsOf, StandsTable } from "../shelves";
import type { LotRow, Stand } from "../shelves";

type OrderLine = {
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly left: number;
  readonly inStock: number;
};
type Box = {
  readonly id: string;
  readonly code: string;
  readonly contents: string;
  readonly lines: readonly Wanted[];
  readonly parent: string | null;
};
type Contents = {
  readonly lines: readonly {
    readonly product: string;
    readonly quantity: number;
  }[];
  readonly boxes: readonly { readonly id: string }[];
};
type Scanned = { readonly kind: string; readonly id: string } | null;

/**
 * Sevk et: what of an order leaves, by lots and boxes, then its paper. The lots of the nearest date
 * are offered first; a lot or a box that is read is added.
 */
const ShipPage: FC<{ readonly order?: string; readonly box?: string }> = ({
  box: opened,
  order,
}) => {
  const navigation = useNavigation<Route>();
  const land = useLanding<Route>();
  const { call } = useEngine();
  const form = useFields({
    fields: {
      contact: {
        kind: "ref",
        label: "Müşteri",
        record: "contact",
        display: "name",
        table: "party_contact",
        required: true,
        filters: CUSTOMERS,
      },
      date: { kind: "date", label: "Tarih", required: true },
      dispatchNo: {
        kind: "text",
        label: "İrsaliye no",
        maxLength: 40,
        help: "e-İrsaliyenin ya da matbu irsaliyenin numarası; sonra da yazılır.",
      },
      plate: { kind: "text", label: "Araç plakası", maxLength: 20 },
      driver: { kind: "text", label: "Şoför", maxLength: 120 },
      reason: {
        kind: "text",
        label: "Tarihi geçen lotun gerekçesi",
        maxLength: 300,
        help: "Yalnız tavsiye edilen tüketim tarihi geçmiş lot sevk edilirken gerekir.",
      },
      note: { kind: "text", label: "Not", multiline: true, maxLength: 1_000 },
    },
    initial: { date: today() },
  });
  const [isTouched, setTouched] = useState(false);
  const [added, setAdded] = useState<readonly Stand[]>([]);
  const [boxes, setBoxes] = useState<readonly Box[]>([]);
  const [typed, setTyped] = useState<Readonly<Record<string, number>>>({});
  /** What is in a box, or on a pallet with the boxes on it. */
  const contentsOf = async (id: string): Promise<readonly Wanted[]> => {
    const { boxes: on, lines: its } = await call<Contents>(
      "trace.package.detail",
      { package: id }
    );
    const rest = await Promise.all(on.map((box) => contentsOf(box.id)));
    return [
      ...its.map((line) => ({ of: line.product, quantity: line.quantity })),
      ...rest.flat(),
    ];
  };
  const boxOf = async (id: string): Promise<Box> => {
    const [row, inside] = await Promise.all([
      call<Row>("trace.package:get", id),
      contentsOf(id),
    ]);
    const code = row["code"] as string;
    if (row["status"] !== "closed")
      throw new Error(
        row["status"] === "open"
          ? `${code} henüz kapatılmadı. Önce kapatın.`
          : `${code} zaten sevk edilmiş.`
      );
    return {
      id,
      code,
      contents: (row["contents"] ?? "Palet") as string,
      lines: inside,
      parent: row["parent"] as string | null,
    };
  };
  const load = useLoad(async () => {
    const closed = await everyRow<Row>(call, "trace.package", {
      filters: { status: ["closed"] },
    });
    if (opened !== undefined) setBoxes([await boxOf(opened)]);
    if (order === undefined) return { closed, lines: [], stands: [] };
    const [row, lines] = await Promise.all([
      call<Row>("orders.order:get", order),
      call<readonly OrderLine[]>("orders.progress", { order }),
    ]);
    form.set({ contact: row["contact"] });
    const waiting = lines.filter(({ left }) => left > 0);
    const stands = await standsOf(
      call,
      [...new Map(waiting.map((line) => [line.product, line])).values()].map(
        ({ inStock, name, product, unit }) => ({
          of: product,
          product,
          name,
          unit,
          there: inStock,
          most: inStock,
        })
      )
    );
    return { closed, lines: waiting, stands };
  }, [order, opened]);
  const lines = load.data?.lines ?? [];
  const stands = [...(load.data?.stands ?? []), ...added];
  const boxed = boxes.flatMap((box) => box.lines);
  const shares = shareOut(stands, {
    wanted: lines.map(({ left, product }) => ({ of: product, quantity: left })),
    boxed,
    typed,
  });
  const chosen = stands.filter(({ key }) => (shares[key] ?? 0) > 0);
  const missing = lines.filter(({ left, product }) => {
    const going = [
      ...boxed,
      ...chosen.map(({ key, of }) => ({
        of,
        quantity: shares[key] as number,
      })),
    ]
      .filter(({ of }) => of === product)
      .reduce((sum, each) => sum + each.quantity, 0);
    return going < left;
  });

  const addBox = async (id: string): Promise<string> => {
    if (boxes.some((box) => box.id === id)) return "Koli zaten ekli.";
    const added = await boxOf(id);
    setBoxes((before) => [...before.filter((box) => box.parent !== id), added]);
    setTouched(true);
    return `${added.code} eklendi.`;
  };
  const addLot = async (id: string): Promise<string> => {
    const lot = await call<LotRow>("stock.lot:get", id);
    const stand = standOf(lot);
    if (!stands.some(({ key }) => key === stand.key)) {
      setAdded((before) => [...before, stand]);
      // One read beside the order goes whole; the quantity is changed on its line.
      setTyped((before) => ({ ...before, [stand.key]: lot.quantity }));
    }
    setTouched(true);
    return `${lot.lot_no} · ${lot.product_name} eklendi.`;
  };
  const read = async (code: string): Promise<string> => {
    const found = await call<Scanned>("shell.scan.route", { code });
    if (found?.kind === "package") return addBox(found.id);
    if (found?.kind === "lot") return addLot(found.id);
    throw new Error(
      found === null
        ? "Bu kod kayıtlı değil."
        : "Lot etiketini ya da koliyi okutun."
    );
  };
  const free = (load.data?.closed ?? []).filter(
    ({ id, parent }) => !boxes.some((box) => box.id === id || box.id === parent)
  );
  return (
    <Wizard
      title="Sevk et"
      testId="new-shipment"
      finishLabel="Sevk et"
      isDirty={isTouched}
      isLoading={load.isLoading && load.data === null}
      error={load.error}
      onRetry={load.reload}
      onCancel={() =>
        navigation.navigate(
          order !== undefined
            ? { view: "order", id: order }
            : opened !== undefined
              ? { view: "package", id: opened }
              : { view: "orders", tab: "shipments" }
        )
      }
      onFinish={async () => {
        const values = form.read();
        try {
          const answer = await call<{
            readonly id: string;
            readonly number: string;
            readonly warnings: readonly string[];
          }>("orders.shipment.post", {
            ...values,
            order: order ?? null,
            dispatchNo: values["dispatchNo"] ?? "",
            plate: values["plate"] ?? "",
            driver: values["driver"] ?? "",
            reason: values["reason"] ?? "",
            note: values["note"] ?? "",
            lines: chosen.map(({ key, lot, product }) => ({
              product,
              lot,
              quantity: shares[key],
            })),
            packages: boxes.map(({ id }) => id),
          });
          setTouched(false);
          toast.success(`${answer.number} sevk edildi.`);
          sayWarnings(answer.warnings);
          land({ view: "shipment", id: answer.id }, "replace");
        } catch (failure) {
          const said = form.refuse(failure);
          throw said === null ? new Error("İşaretli alanı düzeltin.") : failure;
        }
      }}
      steps={[
        {
          id: "goods",
          label: "Ürünler ve koliler",
          validate: () =>
            chosen.length + boxes.length === 0
              ? "Sevk edilecek ürünü ya da koliyi seçin."
              : null,
          render: () => (
            <div className="mfg-cards">
              <ScanBox label="Koli ya da lot okutun" onCode={read} />
              {missing.length === 0 ? null : (
                <Alert tone="info">
                  {`Siparişin tamamı çıkmıyor: ${missing.map(({ name }) => name).join(", ")}. Kalan, siparişte bekler.`}
                </Alert>
              )}
              <StandsTable
                title="Ürünler"
                label="Sevk edilecek"
                stands={stands}
                shares={shares}
                empty={
                  order === undefined
                    ? "Lot etiketini okutun ya da aşağıdan lot seçin."
                    : "Bu siparişin serbest stoğu yok."
                }
                onType={(key, typedQuantity) => {
                  setTouched(true);
                  setTyped((before) => ({ ...before, [key]: typedQuantity }));
                }}
              />
              {order === undefined ? (
                <RecordPicker
                  label="Lot seç"
                  channel="stock.lot"
                  filters={{ state: ["released"] }}
                  value={null}
                  onChange={(id) => {
                    if (id !== null) void addLot(id);
                  }}
                />
              ) : null}
              <Lines<Box>
                title="Eklenen koliler"
                rows={boxes}
                keyOf={({ id }) => id}
                empty="Koli eklenmedi."
                columns={[
                  col("code", "Koli", ({ code }) => code, FIXED),
                  col("contents", "İçerik", ({ contents }) => contents),
                  actions(({ code, id }) => (
                    <RowButton
                      aria-label={`Koliyi çıkar: ${code}`}
                      isWrite={false}
                      onClick={() =>
                        setBoxes((before) =>
                          before.filter((box) => box.id !== id)
                        )
                      }
                    >
                      Çıkar
                    </RowButton>
                  )),
                ]}
              />
              {free.length === 0 ? null : (
                <Lines<Row>
                  title="Sevke hazır koliler"
                  rows={free}
                  keyOf={({ id }) => id}
                  empty="Kapalı koli yok."
                  onOpen={({ id }) =>
                    void addBox(id).catch((error: unknown) =>
                      toast.error((error as Error).message)
                    )
                  }
                  columns={[
                    col("code", "Koli", ({ code }) => code as string, FIXED),
                    col(
                      "contents",
                      "İçerik",
                      ({ contents }) => (contents ?? "Palet") as string
                    ),
                    actions(({ code, id }) => (
                      <RowButton
                        aria-label={`Koliyi ekle: ${code as string}`}
                        isWrite={false}
                        onClick={() =>
                          void addBox(id).catch((error: unknown) =>
                            toast.error((error as Error).message)
                          )
                        }
                      >
                        Ekle
                      </RowButton>
                    )),
                  ]}
                />
              )}
            </div>
          ),
        },
        {
          id: "paper",
          label: "Sevk bilgileri",
          validate: () =>
            form.isValid() ? null : "İşaretli alanları düzeltin.",
          render: () => <FormGrid>{form.draw()}</FormGrid>,
        },
      ]}
    />
  );
};

export { ShipPage };
