import type { JsonValue } from "@handijitcom/data";
import type { Lot, LotId, LotStatus } from "@handijitcom/domain-stock";
import type { LotState } from "@handijitcom/engine-manufacturing-and-erp";

import { refuse } from "./kit";
import type { MfgWorld, ProductHead } from "./world";

const dayWords = (day: string): string => day.split("-").reverse().join(".");

/** What a lot's own state stops, in a sentence. */
const STATE_WORDS: Readonly<Partial<Record<LotStatus, string>>> = {
  quarantine: "karantinada: serbest bırakılmadan kullanılamaz ve sevk edilemez",
  blocked: "bloke: kullanılamaz ve sevk edilemez",
};

type LotUse = {
  readonly head: ProductHead;
  readonly lot: string;
  /** Why a lot past its "tavsiye edilen tüketim tarihi" is used all the same. */
  readonly reason?: string | undefined;
};

type LotSource = { readonly type: string; readonly id: string };

type LotRules = {
  /** Refuses to free a lot by hand that a control or a decision still waits on (3.4/10 and 15). */
  readonly mayRelease: (lot: Lot) => void;
  /** A product's lot by the number on its label; null when it has none of that number. */
  readonly find: (head: ProductHead, lotNo: string) => Lot | null;
  readonly require: (lot: string) => Lot;
  /** Refuses a lot that is not to be used or shipped (engine document 3.4/4 and 14). */
  readonly check: (use: LotUse) => Lot;
  /** Gives a lot a state and keeps why; nothing is written when it has it already. */
  readonly decide: (input: {
    readonly lot: string;
    readonly to: LotState;
    readonly note?: string;
    readonly source?: LotSource;
  }) => void;
};

/** What every movement of a lot asks first, and the ledger of its states. */
const createLotRules = ({
  clock,
  read,
  stock,
  store,
}: Pick<MfgWorld, "clock" | "read" | "stock" | "store">): LotRules => {
  const decisions = store("lot_decision");
  const find: LotRules["find"] = ({ productId }, lotNo) =>
    stock.lots.find(productId as never, lotNo);
  const need: LotRules["require"] = (id) =>
    stock.lots.get(id as LotId) ?? refuse("NOT_FOUND", "Lot bulunamadı.");
  return {
    find,
    require: need,
    mayRelease: ({ id, lotNo }) => {
      const waits = (reason: string, message: string, sql: string): void => {
        if (read.one(sql, id) !== undefined)
          refuse("BLOCKED", `${lotNo} lotu ${message}`, {
            field: "state",
            details: { lot: id, lotNo, reason },
          });
      };
      waits(
        "inspection",
        "kontrol bekliyor: kontrolü tamamlanınca kendiliğinden serbest kalır.",
        `SELECT 1 FROM mfg_inspection WHERE lot_id = ? AND result = 'pending' AND deleted_at IS NULL LIMIT 1`
      );
      waits(
        "nonconformity",
        "için karar verilmemiş uygunsuzluk var. Önce kararını yazın.",
        `SELECT 1 FROM mfg_nonconformity WHERE lot_id = ? AND status = 'open' AND deleted_at IS NULL LIMIT 1`
      );
    },
    check: ({ head, lot: id, reason = "" }) => {
      const lot = need(id);
      if ((lot.productId as string) !== head.productId)
        refuse(
          "INVALID",
          `${lot.lotNo} lotu ${head.name} ürününün lotu değil.`,
          {
            field: "lot",
          }
        );
      const about: Record<string, JsonValue> = {
        lot: lot.id,
        lotNo: lot.lotNo,
        product: head.productId,
      };
      const stopped = STATE_WORDS[lot.status];
      if (stopped !== undefined)
        refuse("BLOCKED", `${lot.lotNo} lotu ${stopped}.`, {
          field: "lot",
          details: { ...about, reason: "lotState", state: lot.status },
        });
      if (
        head.expiryKind === "none" ||
        lot.expiresOn === null ||
        lot.expiresOn >= clock.today()
      )
        return lot;
      const day = dayWords(lot.expiresOn);
      if (head.expiryKind === "use_by")
        refuse(
          "BLOCKED",
          `${lot.lotNo} lotunun son tüketim tarihi geçti (${day}): kullanılamaz ve sevk edilemez. İmha edin ya da tedarikçiye iade edin.`,
          {
            field: "lot",
            details: { ...about, reason: "expired", expiresOn: lot.expiresOn },
          }
        );
      if (reason === "")
        refuse(
          "INVALID",
          `${lot.lotNo} lotunun tavsiye edilen tüketim tarihi geçti (${day}). Yine de kullanmak için gerekçe yazın.`,
          {
            field: "reason",
            details: {
              ...about,
              reason: "bestBefore",
              expiresOn: lot.expiresOn,
            },
          }
        );
      return lot;
    },
    decide: ({ lot: id, note = "", source, to }) => {
      const lot = need(id);
      if (lot.status === to) return;
      stock.lots.setStatus([lot.id], to);
      decisions.insert({
        lot_id: lot.id,
        from_status: lot.status,
        to_status: to,
        note,
        source_type: source?.type ?? null,
        source_id: source?.id ?? null,
      });
    },
  };
};

export type { LotRules, LotSource };
export { createLotRules, dayWords };
