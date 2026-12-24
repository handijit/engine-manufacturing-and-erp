import { sortKeyTr } from "@handijitcom/tr";
import {
  CONTROL_PLAN,
  CONTROL_STAGE_OPTIONS,
  CORRECTIVE_ACTION,
  INSPECTION,
  labelOf,
  LOT_STATES,
  NONCONFORMITY,
  NONCONFORMITY_DECISIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type {
  LotState,
  NonconformityDecision,
} from "@handijitcom/engine-manufacturing-and-erp";
import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  flagClause,
  operation,
  operationTable,
  replaceChildren,
  tableRecord,
  tableView,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { said } from "../goods";
import { freeCode, IN, refuse, stepsOnly } from "../kit";
import type { Leavings } from "../leaving";
import type { LotRules } from "../lots";
import type { Papers } from "../papers";
import { NONCONFORMITY_SOURCE } from "../quality";
import type { NonconformityRow, Quality } from "../quality";
import { MFG_TABLE } from "../schema";
import type { MfgWorld, StoredRow } from "../world";

const told = (sentence: string) => z.string().trim().min(1, sentence).max(2000);
const inInspection = z.object({ inspection: IN.id });
const inNonconformity = z.object({ nonconformity: IN.id });
const inAction = z.object({ action: IN.id });

type PointValue = {
  readonly name: string;
  readonly kind: "attribute" | "measure";
  readonly unit?: string | null;
  readonly lower_limit?: number | null;
  readonly upper_limit?: number | null;
};
type ActionRow = StoredRow & {
  readonly code: string;
  readonly cause: string;
  readonly action: string;
  readonly due_on: string;
  readonly status: "closed" | "done" | "open";
};

/** The goods a nonconformity is about are in the warehouse: not a customer's, not a half-made piece. */
const isHere = ({ lot_id: lot, origin }: NonconformityRow): boolean =>
  origin === "supplier" ||
  origin === "final" ||
  (origin === "production" && lot !== null);

type QualityParts = {
  readonly leavings: Leavings;
  readonly lots: LotRules;
  readonly papers: Papers;
  readonly quality: Quality;
};

/** `quality`: the control plans, the controls, what was not right and what was done about it. */
const qualityModule = (
  world: MfgWorld,
  { leavings, lots, papers, quality }: QualityParts
): OperationTable => {
  const { accountOf, clock, data, headOf, holderOf, nextCode } = world;
  const { operations, read, record, stock, store } = world;

  // --- Kontrol planı ----------------------------------------------------------------------
  const planStore = store("control_plan");
  const pointStore = store("control_point");
  const plans = tableRecord(data, {
    table: MFG_TABLE.control_plan,
    select: `t.code, t.name, t.product_id AS product, p.name AS product_name, t.stage,
      NULLIF(t.operation_name, '') AS operation_name, t.sample_count, t.active,
      (SELECT COUNT(*) FROM mfg_control_point x WHERE x.plan_id = t.id AND x.deleted_at IS NULL) AS point_count`,
    joins: "JOIN product_product p ON p.id = t.product_id",
    booleans: ["active"],
    search: "(t.search || ' ' || p.search)",
    name: "t.name_sort",
    keys: { code: "code_key" },
    sorts: {
      code: "t.code_key",
      name: "t.name_sort",
      product_name: "p.name_sort",
    },
    filters: { stage: "t.stage", product: "t.product_id", active: "t.active" },
    read: ({ id }) => ({
      points: pointStore
        .list({ where: "plan_id = ?", params: [id], orderBy: "sort_order" })
        .map((row) => ({
          name: row["name"],
          kind: row["kind"],
          unit: row["unit"] === "" ? null : row["unit"],
          lower_limit: row["lower_limit"],
          upper_limit: row["upper_limit"],
        })),
    }),
    write: ({ previous, value }) => {
      const product = value("product") as string;
      const stage = value("stage") as string;
      const step =
        stage === "in_process" ? textOf(value("operation_name")).trim() : "";
      const isActive = value("active") !== false;
      const rival = isActive
        ? planStore
            .list({
              where: "product_id = ? AND stage = ? AND active = 1 AND id <> ?",
              params: [product, stage, previous?.id ?? ""],
            })
            .find(
              (row) =>
                uniqueKey(row["operation_name"] as string) === uniqueKey(step)
            )
        : undefined;
      if (rival !== undefined)
        refuse(
          "CONFLICT",
          `Bu ürünün ${labelOf(CONTROL_STAGE_OPTIONS, stage).toLocaleLowerCase("tr-TR")} kontrolü için ${rival["code"] as string} planı var. Onu değiştirin ya da Kullanımda işaretini kaldırın.`,
          { field: "stage" }
        );
      return {
        ...freeCode(
          planStore,
          textOf(value("code")).trim() || nextCode("control_plan", "KP"),
          previous?.id
        ),
        name: value("name"),
        name_sort: sortKeyTr(value("name") as string),
        product_id: product,
        stage,
        operation_name: step,
        sample_count: value("sample_count"),
        active: isActive ? 1 : 0,
      };
    },
    saved: (id, { value }) => {
      replaceChildren(
        data,
        MFG_TABLE.control_point,
        { plan_id: id },
        ["sort_order"],
        (value("points") as readonly PointValue[]).map((point, index) => ({
          sort_order: index + 1,
          name: point.name,
          kind: point.kind,
          unit: point.unit ?? "",
          lower_limit:
            point.kind === "measure" ? (point.lower_limit ?? null) : null,
          upper_limit:
            point.kind === "measure" ? (point.upper_limit ?? null) : null,
        }))
      );
    },
    canRemove: ({ id }) => {
      if (
        read.one(
          "SELECT 1 FROM mfg_inspection WHERE plan_id = ? AND deleted_at IS NULL LIMIT 1",
          id
        ) !== undefined
      )
        refuse(
          "WRONG_STATUS",
          "Bu planla kontrol yapılmış, silinemez. Kullanımda işaretini kaldırın."
        );
    },
  });

  // --- Kontrol ----------------------------------------------------------------------------
  const inspections = tableView(data, {
    table: MFG_TABLE.inspection,
    select: `t.code, k.name AS plan_name, k.product_id AS product, p.name AS product_name, t.lot_id AS lot,
      l.lot_no, k.stage, COALESCE(d.number, w.code, ow.code || ' · ' || o.name, n.code) AS paper, COALESCE(w.id, ow.id) AS "order",
      d.id AS receipt, n.id AS nonconformity, t.opened_at, t.completed_at, t.result, NULLIF(t.note, '') AS note,
      (SELECT c.name FROM employee_staff e JOIN party_contact c ON c.id = e.contact_id
        WHERE e.id = t.inspector_id) AS inspector_name`,
    joins: `JOIN mfg_control_plan k ON k.id = t.plan_id JOIN product_product p ON p.id = k.product_id
      LEFT JOIN stock_lot l ON l.id = t.lot_id
      LEFT JOIN commercialdocument_document d ON d.id = t.source_id
      LEFT JOIN mfg_work_order w ON w.id = t.source_id
      LEFT JOIN mfg_wo_operation o ON o.id = t.source_id LEFT JOIN mfg_work_order ow ON ow.id = o.work_order_id
      LEFT JOIN mfg_nonconformity n ON n.id = t.source_id`,
    search:
      "(t.search || ' ' || p.search || ' ' || IFNULL(lower(l.lot_key), ''))",
    name: "t.code",
    sorts: {
      code: "t.code",
      product_name: "p.name_sort",
      opened_at: "t.opened_at",
    },
    filters: {
      result: "t.result",
      stage: "k.stage",
      product: "k.product_id",
      lot: "t.lot_id",
      order: "COALESCE(w.id, ow.id)",
    },
  });

  // --- Uygunsuzluk ------------------------------------------------------------------------
  const nonconformities = store<NonconformityRow>("nonconformity");
  const nonconformity = (id: string): NonconformityRow =>
    nonconformities.get(id) ??
    refuse("NOT_FOUND", "Uygunsuzluk kaydı bulunamadı.");
  const faults = tableRecord(data, {
    table: MFG_TABLE.nonconformity,
    select: `t.code, t.origin, t.product_id AS product, p.name AS product_name, t.lot_id AS lot, l.lot_no,
      t.qty AS quantity, u.symbol AS unit, a.contact_id AS contact, c.name AS contact_name, t.description,
      w.code AS work_order, t.work_order_id AS "order", i.code AS inspection, t.opened_at, t.decision, NULLIF(t.decision_note, '') AS decision_note,
      t.decided_at, d.number AS paper, t.status`,
    joins: `JOIN product_product p ON p.id = t.product_id JOIN product_unit u ON u.id = p.base_unit_id
      LEFT JOIN stock_lot l ON l.id = t.lot_id LEFT JOIN mfg_work_order w ON w.id = t.work_order_id
      LEFT JOIN mfg_inspection i ON i.id = t.inspection_id
      LEFT JOIN commercialdocument_document d ON d.id = t.return_document_id
      LEFT JOIN party_account a ON a.id = t.account_id LEFT JOIN party_contact c ON c.id = a.contact_id`,
    search:
      "(t.search || ' ' || p.search || ' ' || IFNULL(lower(l.lot_key), ''))",
    name: "t.code",
    sorts: {
      code: "t.code",
      product_name: "p.name_sort",
      opened_at: "t.opened_at",
    },
    filters: {
      status: "t.status",
      origin: "t.origin",
      product: "t.product_id",
      lot: "t.lot_id",
      order: "t.work_order_id",
    },
    write: ({ previous, value }) => {
      if (previous !== null && previous["status"] !== "open")
        refuse(
          "WRONG_STATUS",
          "Karar verilen uygunsuzluk değişmez. Gerekiyorsa önce kararı geri alın."
        );
      const product = value("product") as string;
      const lot = (value("lot") ?? null) as string | null;
      const contact = (value("contact") ?? null) as string | null;
      if (
        lot !== null &&
        (lots.require(lot).productId as string) !== headOf(product).productId
      )
        refuse("INVALID", "Bu lot seçilen ürünün lotu değil.", {
          field: "lot",
        });
      return {
        ...(previous === null
          ? { ...quality.nextCode(), opened_at: clock.now() }
          : {}),
        origin: value("origin"),
        product_id: product,
        lot_id: lot,
        qty: value("quantity"),
        account_id: contact === null ? null : accountOf(contact),
        description: value("description"),
      };
    },
    canRemove: ({ id, inspection, status }) => {
      if (status !== "open")
        refuse(
          "WRONG_STATUS",
          "Karar verilen uygunsuzluk silinmez. Gerekiyorsa önce kararı geri alın."
        );
      if (inspection !== null)
        refuse(
          "WRONG_STATUS",
          "Kontrolün açtığı uygunsuzluk silinmez; kararını yazın."
        );
      if (
        read.one(
          "SELECT 1 FROM mfg_corrective_action WHERE nonconformity_id = ? AND deleted_at IS NULL LIMIT 1",
          id
        ) !== undefined
      )
        refuse(
          "WRONG_STATUS",
          "Bu uygunsuzluğun düzeltici faaliyeti var, silinemez."
        );
    },
  });
  /** Who brought the goods: as the record says, else the receipt the lot came with. */
  const supplierOf = ({ account_id: account, lot_id: lot }: NonconformityRow) =>
    account ??
    read.one<{ id: string }>(
      `SELECT d.account_id AS id FROM stock_movement m JOIN commercialdocument_document d ON d.id = m.source_id
        WHERE m.lot_id = ? AND m.kind = 'receipt' AND d.type = 'purchase_dispatch' LIMIT 1`,
      lot
    )?.id;
  const isReceived = (lot: string): boolean =>
    read.one(
      `SELECT 1 FROM stock_movement WHERE lot_id = ? AND kind = 'receipt' LIMIT 1`,
      lot
    ) !== undefined;

  type Decided = {
    readonly row: NonconformityRow;
    readonly quantity: number;
    readonly note: string;
  };
  /** What each decision does to the goods; answers what the nonconformity keeps of it. */
  const CARRY_OUT: Readonly<
    Record<
      NonconformityDecision,
      (decided: Decided) => {
        readonly status: NonconformityRow["status"];
        readonly document?: string;
        readonly warnings?: readonly string[];
      }
    >
  > = {
    accept: () => ({ status: "closed" }),
    rework: ({ row }) => {
      quality.recheck(row);
      return { status: "decided" };
    },
    scrap: ({ note, quantity, row }) => ({
      status: "closed",
      warnings: isHere(row)
        ? leavings.dispose({
            source: { type: NONCONFORMITY_SOURCE, id: row.id },
            head: headOf(row.product_id),
            lot: row.lot_id,
            quantity,
            reason: "quality",
            note,
          })
        : [],
    }),
    return_to_supplier: ({ note, quantity, row }) => {
      if (
        row.origin !== "supplier" ||
        (row.lot_id !== null && !isReceived(row.lot_id))
      )
        refuse(
          "INVALID",
          "Tedarikçiye dönüş yalnız mal kabulle gelen ürün için seçilir.",
          { field: "decision" }
        );
      const account =
        supplierOf(row) ??
        refuse("INVALID", "Önce uygunsuzluğa tedarikçisini yazın.", {
          field: "decision",
          details: { reason: "noSupplier" },
        });
      const paper = leavings.giveBack({
        contact: holderOf(account).id,
        date: clock.today(),
        reason: "quality",
        note: `${row.code}. ${note}`,
        lines: [
          {
            product: row.product_id,
            lot: row.lot_id,
            quantity,
            warehouse: null,
          },
        ],
      });
      return {
        status: "closed",
        document: paper.id,
        warnings: paper.warnings,
      };
    },
  };

  // --- Düzeltici faaliyet -----------------------------------------------------------------
  const actionStore = store<ActionRow>("corrective_action");
  const isLate = (): string =>
    `(t.status = 'open' AND t.due_on < '${clock.today()}')`;
  const actions = tableRecord(data, {
    table: MFG_TABLE.corrective_action,
    select: () => `t.code, t.subject, t.nonconformity_id AS nonconformity,
      (SELECT n.code FROM mfg_nonconformity n WHERE n.id = t.nonconformity_id) AS nonconformity_code, NULLIF(t.cause, '') AS cause,
      NULLIF(t.action, '') AS action, t.owner_id AS owner, c.name AS owner_name, t.due_on, t.done_on,
      t.checked_on, NULLIF(t.check_note, '') AS check_note, t.status, ${isLate()} AS is_late`,
    joins:
      "JOIN employee_staff e ON e.id = t.owner_id JOIN party_contact c ON c.id = e.contact_id",
    booleans: ["is_late"],
    name: "t.code",
    sorts: { code: "t.code", due_on: "t.due_on" },
    filters: {
      status: "t.status",
      owner: "t.owner_id",
      nonconformity: "t.nonconformity_id",
      late: (value) => flagClause(isLate(), value),
    },
    write: ({ previous, value }) => {
      if (previous !== null && previous["status"] !== "open")
        refuse(
          "WRONG_STATUS",
          "Tamamlanan faaliyet değişmez. Etkili değilse etkinlik kontrolünde yeniden açılır."
        );
      const code = previous === null ? nextCode("corrective_action", "DF") : "";
      return {
        ...(previous === null ? { code, code_key: uniqueKey(code) } : {}),
        subject: value("subject"),
        nonconformity_id: value("nonconformity") ?? null,
        cause: value("cause") ?? "",
        action: value("action") ?? "",
        owner_id: value("owner"),
        due_on: value("due_on"),
      };
    },
    canRemove: ({ status }) => {
      if (status !== "open")
        refuse("WRONG_STATUS", "Tamamlanan faaliyet silinmez.");
    },
  });
  const action = (id: string, status: ActionRow["status"]): ActionRow => {
    const row =
      actionStore.get(id) ??
      refuse("NOT_FOUND", "Düzeltici faaliyet bulunamadı.");
    if (row.status !== status)
      refuse(
        "WRONG_STATUS",
        status === "open"
          ? "Bu faaliyet zaten tamamlandı."
          : "Etkinlik, faaliyet tamamlanınca denetlenir.",
        { details: { status: row.status } }
      );
    return row;
  };

  return {
    ...record(CONTROL_PLAN as never, plans as RecordService),
    ...record(
      INSPECTION as never,
      stepsOnly(
        inspections,
        "Kontrol, ölçümleri yazılıp tamamlanır; sonucu elle değişmez."
      )
    ),
    ...record(NONCONFORMITY as never, faults as RecordService),
    ...record(CORRECTIVE_ACTION as never, actions as RecordService),
    ...operationTable(operations, "quality", {
      "quality.inspection.detail": operation({
        input: inInspection,
        run: ({ inspection: id }) => {
          quality.inspection(id);
          return quality.valuesOf(id).map((row) => ({
            point: row.sort_order,
            sample: row.sample_no,
            name: row.point_name,
            kind: row.kind,
            unit: row.unit,
            lower: row.lower_limit,
            upper: row.upper_limit,
            value: row.value,
            ok: row.is_ok === null ? null : row.is_ok === 1,
          }));
        },
      }),
      "quality.inspection.start": operation({
        input: z.object({
          plan: IN.id,
          lot: IN.id.nullable().default(null),
        }),
        undo: "Kontrol açma",
        run: ({ lot, plan }) =>
          inspections.get(quality.start({ plan, lot, source: null })),
      }),
      "quality.inspection.complete": operation({
        input: inInspection.extend({
          inspector: IN.id.nullable().default(null),
          note: IN.note,
          readings: z
            .array(
              z.object({
                point: z.number().int().min(1),
                sample: z.number().int().min(1),
                value: z.number().int().min(-1e13).max(1e13).nullish(),
                ok: z.boolean().nullish(),
              })
            )
            .max(12_000),
        }),
        write: true,
        run: (input) => quality.complete(input),
      }),
      "quality.nonconformity.decide": operation({
        input: inNonconformity.extend({
          decision: z.enum(
            NONCONFORMITY_DECISIONS as unknown as [string, ...string[]],
            "Kararı seçin."
          ),
          note: told("Kararın nedenini yazın."),
          /** Less than the whole: the rest waits as a nonconformity of its own. */
          quantity: IN.quantity.nullable().default(null),
          /** What the lot is from now on; blank: free when accepted, else as it is. */
          lotState: z
            .enum(LOT_STATES as unknown as [string, ...string[]])
            .nullable()
            .default(null),
        }),
        write: true,
        run: ({ decision, lotState, nonconformity: id, note, quantity }) => {
          const row = nonconformity(id);
          if (row.status === "closed")
            refuse("WRONG_STATUS", `${row.code} kapandı.`);
          const amount = quantity ?? row.qty;
          if (amount > row.qty)
            refuse(
              "INVALID",
              `Uygunsuz miktar ${said(row.qty, headOf(row.product_id))}; fazlası için karar verilmez.`,
              { field: "quantity" }
            );
          // A rework decided on before is dropped with the control that waited for it.
          quality.drop([id]);
          const chosen = decision as NonconformityDecision;
          const {
            document = null,
            status,
            warnings = [],
          } = CARRY_OUT[chosen]({ row, quantity: amount, note });
          nonconformities.update(id, row.version, {
            decision: chosen,
            decision_note: note,
            decided_at: clock.now(),
            qty: amount,
            return_document_id: document,
            status,
          });
          let rest: string | null = null;
          if (amount < row.qty)
            rest = nonconformities.insert({
              ...quality.nextCode(),
              // The same fault, known since the same day.
              opened_at: row.opened_at,
              origin: row.origin,
              inspection_id: row.inspection_id,
              product_id: row.product_id,
              lot_id: row.lot_id,
              work_order_id: row.work_order_id,
              account_id: row.account_id,
              qty: row.qty - amount,
              description: row.description,
            }).id;
          if (row.lot_id !== null) {
            const lot = lots.require(row.lot_id);
            const isFreed =
              chosen === "accept" &&
              lot.status === "quarantine" &&
              lots.waitsFor(lot) === null;
            const to = (lotState ?? (isFreed ? "released" : null)) as LotState;
            if (to === "released") lots.mayRelease(lot);
            if (to !== null)
              lots.decide({
                lot: lot.id,
                to,
                note: `${row.code}: ${note}`,
                source: { type: NONCONFORMITY_SOURCE, id },
              });
          }
          return { rest, warnings };
        },
      }),
      "quality.nonconformity.withdraw": operation({
        input: inNonconformity.extend({ reason: told("Nedenini yazın.") }),
        write: true,
        run: ({ nonconformity: id, reason }) => {
          const row = nonconformity(id);
          if (row.status === "open")
            refuse("WRONG_STATUS", "Bu uygunsuzluk için karar yok.");
          quality.drop([id]);
          if (row.decision === "scrap")
            stock.reverse({ type: NONCONFORMITY_SOURCE, id });
          if (row.return_document_id !== null)
            papers.cancel(
              papers.get(row.return_document_id, "supplier_return"),
              reason
            );
          nonconformities.update(id, row.version, {
            decision: null,
            decision_note: "",
            decided_at: null,
            return_document_id: null,
            status: "open",
          });
          if (
            row.lot_id !== null &&
            lots.require(row.lot_id).status !== "blocked"
          )
            lots.decide({
              lot: row.lot_id,
              to: "quarantine",
              note: `${row.code} kararı geri alındı: ${reason}`,
              source: { type: NONCONFORMITY_SOURCE, id },
            });
          return faults.get(id);
        },
      }),
      "quality.action.complete": operation({
        input: inAction.extend({
          cause: told("Nedenini yazın."),
          work: told("Yapılan faaliyeti yazın."),
          doneOn: IN.day,
        }),
        undo: "Faaliyeti tamamlama",
        run: ({ action: id, cause, doneOn, work }) => {
          const { version } = action(id, "open");
          actionStore.update(id, version, {
            cause,
            action: work,
            done_on: doneOn,
            status: "done",
          });
          return actions.get(id);
        },
      }),
      "quality.action.check": operation({
        input: inAction.extend({
          isEffective: z.boolean(),
          note: told("Neye bakıldığını yazın."),
          checkedOn: IN.day,
          /** When it was not enough: the new last day. */
          dueOn: IN.day.nullable().default(null),
        }),
        undo: "Etkinlik kontrolü",
        run: ({ action: id, checkedOn, dueOn, isEffective, note }) => {
          const { version } = action(id, "done");
          if (!isEffective && dueOn === null)
            refuse("INVALID", "Etkili değilse yeni son günü yazın.", {
              field: "dueOn",
            });
          actionStore.update(id, version, {
            check_note: note,
            checked_on: checkedOn,
            is_effective: isEffective ? 1 : 0,
            ...(isEffective
              ? { status: "closed", closed_at: clock.now() }
              : { status: "open", due_on: dueOn, done_on: null }),
          });
          return actions.get(id);
        },
      }),
    }),
  };
};

export { qualityModule };
