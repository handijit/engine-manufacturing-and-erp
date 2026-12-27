import {
  sayError,
  useEngine,
  useLoad,
} from "@handijitcom/app-kit/program-react";
import { PatternState, WriteFormDialog } from "@handijitcom/app-kit/react";
import { Field, Input, toast } from "@handijitcom/ui";
import type { ReactElement } from "react";
import { useState } from "react";

import { sayWarnings } from "../kit";
import { ScanBox } from "../scan";
import { handOut, shareOut, shelfKey } from "../share-out";
import { standsOf, StandsTable } from "../shelves";
import type { Stand } from "../shelves";

/** A material of an order as `workorders.detail` answers it. */
type Material = {
  readonly material: string | null;
  readonly product: string;
  readonly code: string;
  readonly name: string;
  readonly unit: string;
  readonly isLotTracked: boolean;
  readonly isMade: boolean;
  readonly operation: number | null;
  readonly required: number;
  readonly issued: number;
  readonly free: number;
  readonly missing: number;
};
type Found = Material & {
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly expiresOn: string | null;
  readonly lotQuantity: number | null;
};

/**
 * Malzeme çek: the lots the order still takes, those of the nearest date offered first; a lot that is
 * read takes the place of the offer. Goods without a lot may be taken too.
 */
const IssueDialog = ({
  materials,
  onClose,
  onDone,
  order,
}: {
  readonly order: string;
  readonly materials: readonly Material[];
  readonly onClose: () => void;
  readonly onDone: () => void;
}): ReactElement => {
  const { call } = useEngine();
  const [typed, setTyped] = useState<Readonly<Record<string, number>>>({});
  const [read, setRead] = useState<readonly Stand[]>([]);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setSaving] = useState(false);
  const waiting = materials.filter(({ issued, required }) => required > issued);
  const load = useLoad(
    () =>
      standsOf(
        call,
        waiting.map(
          ({ free, isLotTracked, issued, material, required, ...of }) => ({
            ...of,
            of: material as string,
            there: free,
            // Goods without a lot may go below what is recorded; the engine says so.
            most: isLotTracked ? 0 : required - issued,
          })
        )
      ),
    [order]
  );
  const stands = [
    ...(load.data ?? []),
    ...read.filter(({ key }) => !load.data?.some((stand) => stand.key === key)),
  ];
  const shares = shareOut(stands, {
    // Goods without a lot go by the recipe as the product comes in; here only by hand.
    wanted: waiting.flatMap(({ isLotTracked, issued, material, required }) =>
      isLotTracked
        ? [{ of: material as string, quantity: required - issued }]
        : []
    ),
    boxed: [],
    typed,
  });
  const chosen = stands.filter(({ key }) => (shares[key] ?? 0) > 0);

  const take = async (code: string): Promise<string> => {
    const found = await call<Found>("workorders.issue.find", { order, code });
    const { lot, product } = found;
    const there = found.lotQuantity ?? found.free;
    // Two operations may use one material: it goes to those that still need it, in their order.
    const wanted = waiting
      .filter((each) => each.product === product)
      .map(({ issued, material, required }) => ({
        of: material as string,
        quantity: required - issued,
      }));
    const hand = { lot, there };
    const { given } = handOut(hand, { shelves: stands, typed, wanted });
    // Nothing needs it any more: its line stands all the same, for a quantity typed by hand.
    const taken = given.length > 0 ? given : [found.material as string];
    const added = taken.map((of) => ({
      key: shelfKey(of, lot),
      of,
      stock: lot,
      most: there,
      product,
      lot,
      lotNo: found.lotNo,
      name: found.name,
      unit: found.unit,
      there,
      expiresOn: found.expiresOn,
    }));
    setRead((before) => [
      ...before.filter(({ key }) => !added.some((each) => each.key === key)),
      ...added,
    ]);
    // The lot in the hand is used, not the one the program offered.
    setTyped((before) => {
      const next = handOut(hand, { shelves: stands, typed: before, wanted });
      return given.length > 0
        ? next.typed
        : { ...next.typed, [(added[0] as Stand).key]: 0 };
    });
    const name = `${found.lotNo ?? found.code} · ${found.name}`;
    return given.length > 0
      ? `${name} eklendi.`
      : `${name}: çekilecek miktar kalmadı. Yine de çekecekseniz satırına miktarını yazın.`;
  };
  const submit = async (): Promise<void> => {
    setError(null);
    if (chosen.length === 0) {
      setError("Çekilecek malzemeyi seçin.");
      return;
    }
    setSaving(true);
    try {
      const { warnings } = await call<{ readonly warnings: readonly string[] }>(
        "workorders.issue",
        {
          order,
          reason,
          lines: chosen.map(({ key, lot, of }) => ({
            material: of,
            lot,
            quantity: shares[key],
          })),
        }
      );
      toast.success("Malzeme çekildi.");
      sayWarnings(warnings);
      onDone();
    } catch (failure) {
      setError(sayError(failure));
    } finally {
      setSaving(false);
    }
  };
  return (
    <WriteFormDialog
      isOpen
      title="Malzeme çek"
      submitLabel="Malzemeyi çek"
      size="document"
      isSubmitting={isSaving}
      error={error}
      isDirty={Object.keys(typed).length > 0}
      onClose={onClose}
      onSubmit={submit}
      reads={[load]}
      testId="issue"
    >
      <div className="mfg-cards">
        <ScanBox label="Lot ya da malzeme okutun" onCode={take} />
        <PatternState
          isLoading={load.isLoading && load.data === null}
          error={load.error}
          onRetry={load.reload}
        >
          <StandsTable
            title="Çekilecek malzeme"
            label="Çekilecek"
            stands={stands}
            shares={shares}
            empty="Emrin beklediği malzemenin serbest stoğu yok."
            onType={(key, value) =>
              setTyped((before) => ({ ...before, [key]: value }))
            }
          />
        </PatternState>
        {waiting.some(({ isLotTracked }) => !isLotTracked) ? (
          <p>
            Lotu izlenmeyen malzeme mamul girilince reçeteye göre kendiliğinden
            düşer. Şimdi çekmek isterseniz miktarını yazın.
          </p>
        ) : null}
        <Field
          label="Tarihi geçen lotun gerekçesi"
          hint="Yalnız tavsiye edilen tüketim tarihi geçmiş lot çekilirken gerekir."
        >
          {(props) => (
            <Input
              {...props}
              value={reason}
              maxLength={300}
              onChange={(event) => setReason(event.target.value)}
            />
          )}
        </Field>
      </div>
    </WriteFormDialog>
  );
};

export type { Material };
export { IssueDialog };
