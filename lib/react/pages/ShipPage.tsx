import { today } from "@handijitcom/date";
import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import {
  NewRecordPage,
  useLanding,
  useNavigation,
} from "@handijitcom/app-kit/react";
import { Alert, FormGrid, toast } from "@handijitcom/ui";
import type { FC } from "react";
import { useState } from "react";

import { useFields } from "../form";
import {
  CUSTOMERS,
  everyRow,
  quantity,
  RecordPicker,
  refusal,
  sayWarnings,
  useQuestion,
} from "../kit";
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

const PAPER = ["contact", "date"] as const;
const MORE = ["dispatchNo", "plate", "driver", "reason", "note"] as const;

/**
 * Sevk et: what of an order leaves, by lots and boxes, and to whom. The lots of the nearest date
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
      throw refusal(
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
    const box = opened === undefined ? null : await boxOf(opened);
    if (order === undefined)
      return { box, closed, contact: null, lines: [], stands: [] };
    const [row, lines] = await Promise.all([
      call<Row>("orders.order:get", order),
      call<readonly OrderLine[]>("orders.progress", { order }),
    ]);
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
    return { box, closed, contact: row["contact"], lines: waiting, stands };
  }, [order, opened]);
  // Once: read again after a restore, it does not write over what is being typed.
  const [isStarted, setStarted] = useState(false);
  if (!isStarted && load.data !== null) {
    const { box, contact } = load.data;
    setStarted(true);
    if (box !== null) setBoxes([box]);
    if (contact !== null) form.set({ contact });
  }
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

  /** What goes over the order or over the stock, one sentence each. */
  const doubts = (): readonly string[] => {
    const going = (of: string): number =>
      [
        ...boxed,
        ...chosen.map(({ key, of: each }) => ({
          of: each,
          quantity: shares[key] as number,
        })),
      ]
        .filter((each) => each.of === of)
        .reduce((sum, each) => sum + each.quantity, 0);
    return [...new Set(lines.map(({ product }) => product))].flatMap(
      (product) => {
        const same = lines.filter((line) => line.product === product);
        const { inStock, name, unit } = same[0] as OrderLine;
        const left = same.reduce((sum, line) => sum + line.left, 0);
        const out = going(product);
        return [
          ...(out > left
            ? [
                `${name}: siparişte ${quantity(left, unit)} kaldı, ${quantity(out, unit)} gönderiyorsunuz.`,
              ]
            : []),
          ...(out > inStock
            ? [
                `${name}: depoda ${quantity(inStock, unit)} var, ${quantity(out, unit)} gönderiyorsunuz; stok eksiye düşer.`,
              ]
            : []),
        ];
      }
    );
  };
  const { ask, question } = useQuestion();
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
    throw refusal(
      found === null
        ? "Bu kod kayıtlı değil."
        : "Lot etiketini ya da koliyi okutun."
    );
  };
  const free = (load.data?.closed ?? []).filter(
    ({ id, parent }) => !boxes.some((box) => box.id === id || box.id === parent)
  );
  return (
    <NewRecordPage
      title="Sevk et"
      testId="new-shipment"
      saveLabel="Sevk et"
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
      onSave={async () => {
        const values = form.read();
        const doubt = doubts().join(" ");
        if (doubt !== "" && !(await ask(doubt, "Yine de sevk et")))
          throw refusal("Sevk edilmedi. Miktarları düzeltip yeniden deneyin.");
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
          throw said === null ? refusal("İşaretli alanı düzeltin.") : failure;
        }
      }}
      reads={[load]}
      validate={() =>
        !form.isValid()
          ? "İşaretli alanları düzeltin."
          : chosen.length + boxes.length === 0
            ? "Sevk edilecek ürünü ya da koliyi seçin."
            : null
      }
      hasMoreProblem={form.hasProblem(MORE)}
      more={<FormGrid>{form.draw({ keys: MORE })}</FormGrid>}
    >
      <div className="mfg-cards">
        {question}
        <FormGrid>{form.draw({ keys: PAPER })}</FormGrid>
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
              if (id !== null)
                addLot(id).catch((error: unknown) => {
                  toast.error(sayError(error));
                });
            }}
          />
        ) : null}
        {boxes.length === 0 ? null : (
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
                    setBoxes((before) => before.filter((box) => box.id !== id))
                  }
                >
                  Çıkar
                </RowButton>
              )),
            ]}
          />
        )}
        {free.length === 0 ? null : (
          <Lines<Row>
            title="Sevke hazır koliler"
            rows={free}
            keyOf={({ id }) => id}
            empty="Kapalı koli yok."
            onOpen={({ id }) =>
              addBox(id).then(
                () => undefined,
                (error: unknown) => {
                  toast.error((error as Error).message);
                }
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
                  onClick={async () => {
                    await addBox(id);
                  }}
                >
                  Ekle
                </RowButton>
              )),
            ]}
          />
        )}
      </div>
    </NewRecordPage>
  );
};

export { ShipPage };
