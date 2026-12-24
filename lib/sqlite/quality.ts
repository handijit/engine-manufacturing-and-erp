import { uniqueKey } from "@handijitcom/data";
import { OUTPUT } from "@handijitcom/engine-manufacturing-and-erp";
import type {
  ControlStage,
  NonconformityDecision,
  NonconformityOrigin,
} from "@handijitcom/engine-manufacturing-and-erp";

import { refuse } from "./kit";
import type { LotRules } from "./lots";
import { PAPER_SOURCE } from "./papers";
import { POSTING_SOURCE } from "./production/orders";
import { ONE } from "./recipes";
import type { MfgWorld, StoredRow } from "./world";

/** What a control was opened for. */
const ORDER_SOURCE = "mfg.work_order";
const OPERATION_SOURCE = "mfg.operation";
const NONCONFORMITY_SOURCE = "mfg.nonconformity";
const INSPECTION_SOURCE = "mfg.inspection";
const HAND_SOURCE = "mfg.control_plan";

/** A receipt `m` that was not taken back. */
const STANDING_RECEIPT = `m.kind = 'receipt' AND m.source_type = '${PAPER_SOURCE}' AND m.reverses_id IS NULL
  AND NOT EXISTS (SELECT 1 FROM stock_movement r WHERE r.reverses_id = m.id)`;

type Source = { readonly type: string; readonly id: string };

type PlanRow = StoredRow & {
  readonly name: string;
  readonly product_id: string;
  readonly stage: ControlStage;
  readonly operation_name: string;
  readonly sample_count: number;
};
type InspectionRow = StoredRow & {
  readonly code: string;
  readonly plan_id: string;
  readonly lot_id: string | null;
  readonly source_type: string;
  readonly source_id: string;
  readonly result: "failed" | "passed" | "pending";
};
type ValueRow = StoredRow & {
  readonly point_name: string;
  readonly kind: "attribute" | "measure";
  readonly unit: string;
  readonly lower_limit: number | null;
  readonly upper_limit: number | null;
  readonly sort_order: number;
  readonly sample_no: number;
  readonly value: number | null;
  readonly is_ok: number | null;
};
type NonconformityRow = StoredRow & {
  readonly code: string;
  readonly origin: NonconformityOrigin;
  readonly inspection_id: string | null;
  readonly product_id: string;
  readonly lot_id: string | null;
  readonly work_order_id: string | null;
  readonly account_id: string | null;
  readonly qty: number;
  readonly description: string;
  readonly decision: NonconformityDecision | null;
  readonly return_document_id: string | null;
  readonly status: "closed" | "decided" | "open";
};

/** One sample of one point as it was looked at. */
type Reading = {
  readonly point: number;
  readonly sample: number;
  /** `Qty4`, of a measured point. */
  readonly value?: number | null | undefined;
  /** Of a point that is right or not. */
  readonly ok?: boolean | null | undefined;
};

type Quality = {
  /**
   * Goods came, were made, or an operation began: opens the control the product's plan asks for and
   * holds its lot until it passes. Answers the control, null when no plan asks for one.
   */
  readonly expect: (input: {
    readonly product: string;
    readonly stage: ControlStage;
    readonly source: Source;
    readonly lot?: string | null;
    readonly operation?: string;
  }) => string | null;
  /** Opens a control by hand, or the one that waits already. */
  readonly start: (input: {
    readonly plan: string;
    readonly lot: string | null;
    readonly source: Source | null;
  }) => string;
  /**
   * Takes back the controls that wait for what never was: a cancelled receipt, an order's work. The
   * control of a lot another receipt brought too stays, for the goods that are still there.
   */
  readonly drop: (sources: readonly string[]) => void;
  readonly inspection: (id: string) => InspectionRow;
  readonly valuesOf: (inspection: string) => readonly ValueRow[];
  /** Writes what was seen; answers how the control came out and the nonconformity it opened. */
  readonly complete: (input: {
    readonly inspection: string;
    readonly readings: readonly Reading[];
    readonly inspector: string | null;
    readonly note: string;
  }) => {
    readonly result: "failed" | "passed";
    readonly nonconformity: string | null;
  };
  /** Opens the control a rework waits for, from the plan of its own control or of the product. */
  readonly recheck: (row: NonconformityRow) => string;
  /** The next number of the nonconformities. */
  readonly nextCode: () => { readonly code: string; readonly code_key: string };
};

const STAGE_ORIGIN: Readonly<Record<ControlStage, NonconformityOrigin>> = {
  incoming: "supplier",
  in_process: "production",
  final: "final",
};

const spoken = (value: number): string =>
  (value / ONE).toLocaleString("tr-TR", { maximumFractionDigits: 4 });
/** The limits of a point as a sentence writes them: 9,95–10,05 mm. */
const limitsOf = ({
  lower_limit: lower,
  unit,
  upper_limit: upper,
}: Pick<ValueRow, "lower_limit" | "unit" | "upper_limit">): string => {
  const range =
    lower === null
      ? `en çok ${spoken(upper as number)}`
      : upper === null
        ? `en az ${spoken(lower)}`
        : `${spoken(lower)}–${spoken(upper)}`;
  return unit === "" ? range : `${range} ${unit}`;
};

const isWithin = (
  value: number,
  { lower_limit: lower, upper_limit: upper }: ValueRow
): boolean =>
  (lower === null || value >= lower) && (upper === null || value <= upper);

/** The controls: what opens them, what they come to, and what that does to a lot (3.4/9 and 10). */
const createQuality = (
  world: MfgWorld,
  { lots }: { readonly lots: LotRules }
): Quality => {
  const { clock, headOf, nextCode: next, read, store } = world;
  const plans = store<PlanRow>("control_plan");
  const points = store<ValueRow & { readonly name: string }>("control_point");
  const inspections = store<InspectionRow>("inspection");
  const values = store<ValueRow>("inspection_value");
  const nonconformities = store<NonconformityRow>("nonconformity");

  const coded = (series: string, prefix: string) => {
    const code = next(series, prefix);
    return { code, code_key: uniqueKey(code) };
  };
  const nextCode: Quality["nextCode"] = () => coded("nonconformity", "UYG");
  const inspection: Quality["inspection"] = (id) =>
    inspections.get(id) ?? refuse("NOT_FOUND", "Kontrol bulunamadı.");
  const valuesOf: Quality["valuesOf"] = (id) =>
    values.list({
      where: "inspection_id = ?",
      params: [id],
      orderBy: "sort_order, sample_no",
    });

  const open = (plan: PlanRow, lot: string | null, source: Source): string => {
    const [waiting] = inspections.list({
      where: `plan_id = ? AND result = 'pending' AND ${lot === null ? "source_id = ?" : "lot_id = ?"}`,
      params: [plan.id, lot ?? source.id],
    });
    if (waiting !== undefined) return waiting.id;
    const { id } = inspections.insert({
      ...coded("inspection", "KK"),
      plan_id: plan.id,
      lot_id: lot,
      source_type: source.type,
      source_id: source.id,
      opened_at: clock.now(),
    });
    // The plan may change tomorrow: a control keeps the limits it was opened with.
    for (const point of points.list({
      where: "plan_id = ?",
      params: [plan.id],
      orderBy: "sort_order",
    }))
      for (let sample = 1; sample <= plan.sample_count; sample += 1)
        values.insert({
          inspection_id: id,
          point_name: point.name,
          kind: point.kind,
          unit: point.unit,
          lower_limit: point.lower_limit,
          upper_limit: point.upper_limit,
          sort_order: point.sort_order,
          sample_no: sample,
        });
    return id;
  };
  const planOf = (id: string): PlanRow =>
    plans.get(id) ?? refuse("NOT_FOUND", "Kontrol planı bulunamadı.");
  const planFor = (
    product: string,
    stages: readonly ControlStage[],
    operation = ""
  ): PlanRow | undefined =>
    plans
      .list({ where: "product_id = ? AND active = 1", params: [product] })
      .find(
        (plan) =>
          stages.includes(plan.stage) &&
          uniqueKey(plan.operation_name) === uniqueKey(operation)
      );

  const reworksOf = ({
    lot_id: lot,
    source_id: source,
  }: InspectionRow): readonly NonconformityRow[] =>
    nonconformities.list({
      where: "status = 'decided' AND (id = ? OR lot_id = ?)",
      params: [source, lot],
    });
  /** How much a control that failed speaks of: the lot, or what its receipt or order brought. */
  const amountOf = (row: InspectionRow, product: string): number => {
    const [sql, id] =
      row.lot_id !== null
        ? [
            `SELECT SUM(b.quantity) AS n FROM stock_balance b JOIN stock_warehouse w ON w.id = b.warehouse_id
              AND w.kind <> 'virtual' WHERE b.lot_key = ?1 AND ?2 <> ''`,
            row.lot_id,
          ]
        : row.source_type === OPERATION_SOURCE
          ? [
              `SELECT t.planned_qty AS n FROM mfg_wo_operation o JOIN mfg_work_order t ON t.id = o.work_order_id
                WHERE o.id = ?1 AND ?2 <> ''`,
              row.source_id,
            ]
          : [
              `SELECT SUM(m.quantity) AS n FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id
                WHERE v.product_id = ?2 AND ((m.source_type = '${PAPER_SOURCE}' AND m.source_id = ?1)
                  OR (m.source_type = '${POSTING_SOURCE}' AND m.source_id IN (SELECT id FROM mfg_posting
                    WHERE work_order_id = ?1 AND kind = 'output' AND reversed_at IS NULL)))`,
              row.source_id,
            ];
    const found = read.one<{ n: number | null }>(sql, id, product)?.n ?? 0;
    // A lot that has all been used is still wrong: one piece says so.
    return found > 0 ? found : ONE;
  };
  /** The order a control stands in, and the firm that brought what it looked at. */
  const originOf = ({ lot_id: lot, source_id: source }: InspectionRow) => ({
    work_order_id:
      read.one<{ id: string }>(
        `SELECT t.id FROM mfg_work_order t WHERE t.id = ?1 OR t.output_lot_id = ?2
          OR t.id = (SELECT work_order_id FROM mfg_wo_operation WHERE id = ?1) LIMIT 1`,
        source,
        lot
      )?.id ?? null,
    account_id:
      read.one<{ id: string }>(
        `SELECT d.account_id AS id FROM commercialdocument_document d WHERE d.type = 'purchase_dispatch'
          AND (d.id = ?1 OR d.id = (SELECT m.source_id FROM stock_movement m
            WHERE m.lot_id = ?2 AND ${STANDING_RECEIPT} ORDER BY m.id DESC LIMIT 1))
          ORDER BY d.id = ?1 DESC LIMIT 1`,
        source,
        lot
      )?.id ?? null,
  });
  /** The latest receipt that still stands of a lot with goods in it. */
  const receiptLeft = (lot: string): string | undefined =>
    read.one<{ id: string }>(
      `SELECT m.source_id AS id FROM stock_movement m WHERE m.lot_id = ?1 AND ${STANDING_RECEIPT}
          AND (SELECT SUM(b.quantity) FROM stock_balance b JOIN stock_warehouse w ON w.id = b.warehouse_id
            AND w.kind <> 'virtual' WHERE b.lot_key = ?1) > 0
        ORDER BY m.id DESC LIMIT 1`,
      lot
    )?.id;

  return {
    nextCode,
    inspection,
    valuesOf,
    expect: ({ lot = null, operation, product, source, stage }) => {
      const plan = planFor(product, [stage], operation);
      if (plan === undefined) return null;
      if (lot !== null && lots.require(lot).status !== "blocked")
        lots.decide({
          lot,
          to: "quarantine",
          note: "Kontrol bekliyor",
          source,
        });
      return open(plan, lot, source);
    },
    start: ({ lot, plan: id, source }) => {
      const plan = planOf(id);
      if (
        lot !== null &&
        (lots.require(lot).productId as string) !== plan.product_id
      )
        refuse("INVALID", "Bu lot planın ürününün lotu değil.", {
          field: "lot",
        });
      return open(
        plan,
        lot,
        source ??
          (lot === null
            ? { type: HAND_SOURCE, id }
            : { type: "stock.lot", id: lot })
      );
    },
    recheck: (row) => {
      const own =
        row.inspection_id === null
          ? undefined
          : planOf(inspection(row.inspection_id).plan_id);
      const plan =
        own ??
        planFor(row.product_id, ["final", "incoming"]) ??
        refuse(
          "INVALID",
          `${headOf(row.product_id).name} için kontrol planı yok. Yeniden işleneni denetlemek için önce planını yazın.`,
          { field: "decision", details: { reason: "noPlan" } }
        );
      return open(plan, row.lot_id, { type: NONCONFORMITY_SOURCE, id: row.id });
    },
    drop: (sources) => {
      for (const {
        id,
        lot_id: lot,
        source_type: type,
        version,
      } of inspections.list({
        where:
          "result = 'pending' AND source_id IN (SELECT value FROM json_each(?))",
        params: [JSON.stringify(sources)],
      })) {
        const receipt =
          lot !== null && type === PAPER_SOURCE ? receiptLeft(lot) : undefined;
        if (receipt !== undefined) {
          inspections.update(id, version, { source_id: receipt });
          continue;
        }
        for (const value of valuesOf(id))
          values.remove(value.id, value.version);
        inspections.remove(id, version);
      }
    },
    complete: ({ inspection: id, inspector, note, readings }) => {
      const row = inspection(id);
      if (row.result !== "pending")
        refuse(
          "DOCUMENT_FINAL",
          `${row.code} tamamlandı; ölçümleri değişmez. Gerekiyorsa yeni kontrol açın.`
        );
      const plan = planOf(row.plan_id);
      const at = clock.now();
      const seen = new Map(
        readings.map((each) => [
          `${String(each.point)}/${String(each.sample)}`,
          each,
        ])
      );
      const wrong: string[] = [];
      for (const value of valuesOf(id)) {
        const said = seen.get(
          `${String(value.sort_order)}/${String(value.sample_no)}`
        );
        const measured = said?.value ?? null;
        const isMeasured = value.kind === "measure";
        const isOk =
          isMeasured && measured !== null
            ? isWithin(measured, value)
            : (said?.ok ?? null);
        if (isOk === null || (isMeasured && measured === null))
          return refuse(
            "INVALID",
            `${value.point_name}, ${String(value.sample_no)}. numune: ${isMeasured ? "ölçüsünü yazın" : "uygun mu, seçin"}.`,
            { field: "readings" }
          );
        if (!isOk)
          wrong.push(
            isMeasured
              ? `${value.point_name} ${spoken(measured as number)} (${limitsOf(value)})`
              : `${value.point_name} uygun değil`
          );
        values.update(value.id, value.version, {
          value: isMeasured ? measured : null,
          is_ok: isOk ? 1 : 0,
          completed_at: at,
        });
      }
      const result = wrong.length === 0 ? "passed" : "failed";
      inspections.update(id, row.version, {
        result,
        completed_at: at,
        inspector_id: inspector,
        note,
      });
      world.outputs.render({ output: OUTPUT.inspectionReport, record: id });
      const source = { type: INSPECTION_SOURCE, id };
      const reworks = reworksOf(row);
      if (result === "passed") {
        for (const each of reworks)
          nonconformities.update(each.id, each.version, { status: "closed" });
        if (row.lot_id !== null) {
          const lot = lots.require(row.lot_id);
          if (lot.status === "quarantine" && lots.waitsFor(lot) === null)
            lots.decide({
              lot: lot.id,
              to: "released",
              note: `${row.code} geçti`,
              source,
            });
        }
        return { result, nonconformity: null };
      }
      if (row.lot_id !== null && lots.require(row.lot_id).status !== "blocked")
        lots.decide({
          lot: row.lot_id,
          to: "quarantine",
          note: `${row.code} kaldı`,
          source,
        });
      const description = `${row.code} kaldı: ${wrong.join("; ")}`.slice(
        0,
        1_000
      );
      const [again] = reworks;
      if (again !== undefined) {
        // Reworked and still not right: the same nonconformity waits for a decision again. It
        // keeps the control that opened it; the later ones name it as their source.
        nonconformities.update(again.id, again.version, {
          status: "open",
          decision: null,
          decided_at: null,
          description,
        });
        return { result, nonconformity: again.id };
      }
      const { id: opened } = nonconformities.insert({
        ...nextCode(),
        opened_at: at,
        origin: STAGE_ORIGIN[plan.stage],
        inspection_id: id,
        product_id: plan.product_id,
        lot_id: row.lot_id,
        ...originOf(row),
        qty: amountOf(row, plan.product_id),
        description,
      });
      return { result, nonconformity: opened };
    },
  };
};

export type {
  InspectionRow,
  NonconformityRow,
  PlanRow,
  Quality,
  Reading,
  ValueRow,
};
export {
  createQuality,
  limitsOf,
  NONCONFORMITY_SOURCE,
  OPERATION_SOURCE,
  ORDER_SOURCE,
};
