import {
  BREAKDOWN,
  EQUIPMENT,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { EquipmentState } from "@handijitcom/engine-manufacturing-and-erp";
import { uniqueKey } from "@handijitcom/data";
import type { ObjectId, PlanRuleId } from "@handijitcom/domain-asset";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  fieldOf,
  flagClause,
  operation,
  operationTable,
  searchClause,
  tableRecord,
  textOf,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Equipment, EquipmentKind, EquipmentRow } from "../equipment";
import { IN, refuse } from "../kit";
import { MFG_TABLE } from "../schema";
import type { MfgWorld, StoredRow } from "../world";

const MAX_LISTED = 5_000;
const inEquipment = z.object({ equipment: IN.id });
const told = (sentence: string) => z.string().trim().min(1, sentence).max(1000);

/** A service plan as the form has it. */
type PlanValue = {
  readonly name: string;
  readonly interval?: number | null;
  readonly interval_unit?: "day" | "month" | null;
  readonly meter_every?: number | null;
  readonly start_on?: string | null;
  readonly start_meter?: number | null;
  readonly reminder_days?: number | null;
};
/** An equipment's row with what its object and its station say. */
type CardRow = EquipmentRow & {
  readonly code: string;
  readonly name: string;
  readonly note: string;
  readonly in_service_on: string | null;
  readonly object_status: string;
  readonly station_name: string | null;
};
type BreakdownRow = StoredRow & {
  readonly code: string;
  readonly equipment_id: string;
  readonly reported_at: string;
  readonly fixed_at: string | null;
};

/** `equipment`: the machines and moulds, the service they wait for, and what broke. */
const equipmentModule = (
  world: MfgWorld,
  { equipment }: { readonly equipment: Equipment }
): OperationTable => {
  const { asset, clock, data, nextCode, operations, read, record, store } =
    world;
  const rows = store<EquipmentRow>("equipment");
  const breakdowns = store<BreakdownRow>("breakdown");

  // --- Makine ve kalıp --------------------------------------------------------------------
  const cards = (
    where: string,
    params: readonly (number | string)[] = []
  ): readonly CardRow[] =>
    read.all<CardRow>(
      `SELECT t.*, o.code, o.name, o.note, o.in_service_on, o.status AS object_status, w.name AS station_name
        FROM mfg_equipment t JOIN asset_object o ON o.id = t.object_id
        LEFT JOIN mfg_workcenter w ON w.id = t.workcenter_id
        WHERE t.deleted_at IS NULL AND ${where} ORDER BY o.code_key LIMIT ${String(MAX_LISTED)}`,
      ...params
    );
  const cardOf = (row: CardRow) => {
    const plans = equipment.plansOf(row);
    const dated = plans.flatMap(({ plan }) => plan.state.dueOn ?? []).sort();
    const metered = plans
      .flatMap(({ plan }) => plan.state.nextMeter ?? [])
      .sort((a, b) => a - b);
    return {
      id: row.id,
      version: row.version,
      created_at: row.created_at,
      updated_at: row.updated_at,
      deleted_at: null,
      code: row.code,
      name: row.name,
      kind: row.kind,
      workcenter: row.workcenter_id,
      workcenter_name: row.station_name,
      cavities: row.cavities,
      opening_meter: row.opening_meter,
      meter: equipment.meterOf(row),
      in_service_on: row.in_service_on,
      next_on: dated[0] ?? null,
      next_meter: metered[0] ?? null,
      state: equipment.stateOf(row, row.object_status, plans),
      active: row.object_status !== "inactive",
      note: row.note === "" ? null : row.note,
      plans: plans.map(({ plan }) => ({
        name: plan.name,
        interval: plan.interval?.every ?? null,
        interval_unit: plan.interval?.unit ?? null,
        meter_every: plan.meterEvery,
        start_on: plan.startOn,
        start_meter: plan.startMeter,
        reminder_days: plan.reminderDays,
      })),
    };
  };
  const openFault = (id: string): boolean =>
    read.one(
      "SELECT 1 FROM mfg_breakdown WHERE equipment_id = ? AND fixed_at IS NULL AND deleted_at IS NULL",
      id
    ) !== undefined;
  /** Its object says "faulty" exactly while a fault of it is open. */
  const keepStatus = (id: string): void => {
    const { object_id: object } = equipment.get(id);
    const { code, status, typeId, version } = asset.objects.get(
      object as ObjectId
    ) as NonNullable<ReturnType<typeof asset.objects.get>>;
    const wanted =
      status === "inactive" ? status : openFault(id) ? "faulty" : "active";
    if (wanted !== status)
      asset.objects.save({
        id: object as ObjectId,
        version,
        typeId,
        code,
        status: wanted,
      });
  };
  /**
   * The plans of the form over those there are: one of the same name goes on, others go. A single
   * plan under a new name in place of a single one that is gone is that plan, renamed.
   */
  const keepPlans = (
    object: ObjectId,
    meter: number,
    given: readonly PlanValue[]
  ): void => {
    const stored = new Map(
      asset.plans.list(object).map((plan) => [uniqueKey(plan.name), plan])
    );
    const names = new Set(given.map(({ name }) => uniqueKey(name)));
    const lost = [...stored.keys()].filter((key) => !names.has(key));
    const added = [...names].filter((key) => !stored.has(key));
    const [from, to] = [lost[0], added[0]];
    if (
      from !== undefined &&
      to !== undefined &&
      lost.length === 1 &&
      added.length === 1 &&
      given.length === stored.size
    ) {
      stored.set(
        to,
        stored.get(from) as NonNullable<ReturnType<typeof stored.get>>
      );
      stored.delete(from);
    }
    const kept = new Set<string>();
    for (const plan of given) {
      const key = uniqueKey(plan.name);
      if (kept.has(key))
        refuse("INVALID", `${plan.name} bakımı iki kez yazılmış.`, {
          field: "plans",
        });
      kept.add(key);
      const before = stored.get(key);
      const every = plan.meter_every ?? null;
      asset.plans.save({
        id: before?.id ?? null,
        ...(before === undefined ? {} : { version: before.version }),
        objectId: object,
        name: plan.name,
        interval:
          plan.interval === null || plan.interval === undefined
            ? null
            : {
                unit: plan.interval_unit as "day" | "month",
                every: plan.interval,
              },
        meterEvery: every,
        startOn: plan.start_on ?? before?.startOn ?? clock.today(),
        startMeter: every === null ? null : (plan.start_meter ?? meter),
        ...(plan.reminder_days === null || plan.reminder_days === undefined
          ? {}
          : { reminderDays: plan.reminder_days }),
      });
    }
    for (const [key, { id, version }] of stored)
      if (!kept.has(key)) asset.plans.remove(id, version);
  };
  /** A station works with one mould at a time. */
  const refuseSecondMould = (station: string, id: string): void => {
    const [other] = cards(
      "t.kind = 'mould' AND t.workcenter_id = ? AND t.id <> ?",
      [station, id]
    );
    if (other !== undefined)
      refuse(
        "CONFLICT",
        `${other.station_name as string} istasyonunda ${other.name} takılı. Önce onu rafa alın.`,
        { field: "workcenter" }
      );
  };
  const service: RecordService = {
    list: ({ filters, limit, offset, search, sort }) => {
      const { params, sql } = searchClause("o.search", search);
      const wanted = (id: string, value: unknown): boolean => {
        const asked = filters[id] as readonly unknown[] | undefined;
        return asked === undefined || asked.includes(value);
      };
      const found = cards(sql || "1", params as readonly string[])
        .map(cardOf)
        .filter(
          (row) =>
            wanted("state", row.state) &&
            wanted("kind", row.kind) &&
            wanted("workcenter", row.workcenter)
        );
      const by = sort.field === "name" ? "name" : "code";
      found.sort((a, b) => a[by].localeCompare(b[by], "tr"));
      if (sort.direction === "desc") found.reverse();
      return {
        rows: found.slice(offset, offset + limit),
        total: found.length,
      };
    },
    get: (id) => {
      const [row] = cards("t.id = ?", [id]);
      return row === undefined ? null : cardOf(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      const kind = value("kind") as EquipmentKind;
      if (previous !== null && previous["kind"] !== kind)
        refuse("INVALID", "Makine sonradan kalıba, kalıp makineye dönmez.", {
          field: "kind",
        });
      const station = (value("workcenter") ?? null) as string | null;
      if (kind === "mould" && station !== null)
        refuseSecondMould(station, id ?? "");
      const typed = textOf(value("code")).trim();
      const code = typed || nextCode("equipment", "MK");
      const [taken] = cards("o.code_key = ? AND t.id <> ?", [
        uniqueKey(code),
        id ?? "",
      ]);
      if (taken !== undefined)
        refuse(
          "CONFLICT",
          `${code} kodu ${taken.name} kaydında kullanılıyor.`,
          {
            field: "code",
          }
        );
      const before = id === null ? null : equipment.get(id);
      const stored =
        before === null
          ? null
          : asset.objects.get(before.object_id as ObjectId);
      const isActive = value("active") !== false;
      const object = asset.objects.save({
        id: stored?.id ?? null,
        ...(stored === null ? {} : { version: stored.version }),
        typeId: equipment.typeOf(kind) as never,
        code,
        name: value("name") as string,
        note: textOf(value("note")),
        inServiceOn: (value("in_service_on") ?? null) as string | null,
        status: isActive ? "active" : "inactive",
      });
      const row = {
        object_id: object,
        kind,
        workcenter_id: station,
        cavities: kind === "mould" ? value("cavities") : 1,
        opening_meter: value("opening_meter"),
      };
      const saved =
        id === null
          ? rows.insert(row).id
          : rows.update(id, version as number, row).id;
      if (isActive) keepStatus(saved);
      keepPlans(
        object,
        equipment.meterOf(equipment.get(saved)),
        (value("plans") ?? []) as readonly PlanValue[]
      );
      return saved;
    },
    remove: ({ id, version }) => {
      if (
        read.one(
          `SELECT 1 FROM mfg_equipment_usage WHERE equipment_id = ?1
            UNION ALL SELECT 1 FROM mfg_breakdown WHERE equipment_id = ?1 AND deleted_at IS NULL
            UNION ALL SELECT 1 FROM asset_plan_completion c JOIN mfg_equipment e ON e.object_id = c.object_id
              WHERE e.id = ?1 LIMIT 1`,
          id
        ) !== undefined
      )
        refuse(
          "WRONG_STATUS",
          "Kullanımı, bakımı ya da arızası yazılmış, silinemez. Kullanımda işaretini kaldırın."
        );
      const { object_id: object } = equipment.get(id);
      rows.remove(id, version);
      const stored = asset.objects.get(object as ObjectId);
      asset.objects.remove(object as ObjectId, stored?.version as number);
    },
  };

  // --- Arıza ------------------------------------------------------------------------------
  const faults = tableRecord(data, {
    table: MFG_TABLE.breakdown,
    select: `t.code, t.equipment_id AS equipment, o.name AS equipment_name, w.name AS workcenter_name,
      t.reported_at, t.description, t.reported_by, t.fixed_at, NULLIF(t.work_done, '') AS work_done,
      NULLIF(t.fixed_by, '') AS fixed_by, t.fixed_at IS NULL AS is_open,
      CAST(ROUND((julianday(t.fixed_at) - julianday(t.reported_at)) * 1440) AS INTEGER) AS minutes`,
    joins: `JOIN mfg_equipment e ON e.id = t.equipment_id JOIN asset_object o ON o.id = e.object_id
      LEFT JOIN mfg_workcenter w ON w.id = e.workcenter_id`,
    booleans: ["is_open"],
    search: "(t.search || ' ' || o.search)",
    name: "t.code",
    sorts: {
      code: "t.code",
      reported_at: "t.reported_at",
    },
    filters: {
      equipment: "t.equipment_id",
      open: (value) => flagClause("(t.fixed_at IS NULL)", value),
    },
    write: ({ previous, value }) => {
      const id = value("equipment") as string;
      equipment.get(id);
      if (previous !== null && previous["equipment"] !== id)
        refuse("INVALID", "Arızanın makinesi değişmez.", {
          field: "equipment",
        });
      const at = (value("reported_at") ?? clock.now()) as string;
      if (Date.parse(at) > Date.parse(clock.now()))
        refuse("INVALID", "Arıza ileri bir saate yazılmaz.", {
          field: "reported_at",
        });
      const fixed = (previous?.["fixed_at"] ?? null) as string | null;
      if (fixed !== null && at > fixed)
        refuse("INVALID", "Arıza giderildiği andan sonra başlayamaz.", {
          field: "reported_at",
        });
      const code = previous === null ? nextCode("breakdown", "ARZ") : "";
      return {
        ...(previous === null ? { code, code_key: uniqueKey(code) } : {}),
        equipment_id: id,
        reported_at: at,
        description: value("description"),
        reported_by: value("reported_by") ?? null,
      };
    },
    saved: (_id, { value }) => {
      keepStatus(value("equipment") as string);
    },
    removed: ({ equipment: id }) => {
      keepStatus(id as string);
    },
  });

  const plan = (id: string) =>
    asset.plans.get(id as PlanRuleId) ??
    refuse("NOT_FOUND", "Bakım planı bulunamadı.");

  return {
    ...record(EQUIPMENT as never, service),
    ...record(BREAKDOWN as never, faults as RecordService),
    ...operationTable(operations, "equipment", {
      "equipment.detail": operation({
        input: inEquipment,
        run: ({ equipment: id }) => {
          const row = equipment.get(id);
          const plans = equipment.plansOf(row);
          return {
            plans: plans.map(({ plan: each, status }) => ({
              id: each.id,
              name: each.name,
              interval: each.interval,
              meterEvery: each.meterEvery,
              lastOn: each.state.lastDoneOn,
              lastMeter: each.state.lastDoneMeter,
              nextOn: each.state.dueOn,
              nextMeter: each.state.nextMeter,
              status,
            })),
            completions: plans
              .flatMap(({ plan: each }) =>
                asset.plans.completions(each.id).map((done) => ({
                  id: done.id,
                  name: each.name,
                  on: done.doneOn,
                  meter: done.meter,
                  note: done.note,
                  isCancelled: done.voided,
                }))
              )
              .sort((a, b) => b.on.localeCompare(a.on)),
          };
        },
      }),
      "equipment.move": operation({
        input: inEquipment.extend({
          /** Null: on the shelf. */
          workcenter: IN.id.nullable(),
        }),
        undo: "Kalıp değişimi",
        run: ({ equipment: id, workcenter }) => {
          const row = equipment.get(id);
          if (row.kind !== "mould")
            refuse(
              "INVALID",
              "Yalnız kalıp takılıp çıkarılır; makinenin istasyonu kendi kaydında değişir."
            );
          if (workcenter !== null) refuseSecondMould(workcenter, id);
          rows.update(id, row.version, { workcenter_id: workcenter });
          return service.get(id);
        },
      }),
      "equipment.due": operation({
        input: IN.noInput,
        run: () =>
          cards("o.status <> 'inactive'")
            .flatMap((row) =>
              equipment
                .plansOf(row)
                .filter(({ status }) => status !== "ok")
                .map(({ plan: each, status }) => ({
                  plan: each.id,
                  name: each.name,
                  equipment: row.id,
                  equipmentName: row.name,
                  workcenterName: row.station_name,
                  meter: equipment.meterOf(row),
                  nextOn: each.state.dueOn,
                  nextMeter: each.state.nextMeter,
                  status,
                }))
            )
            .sort((a, b) => (a.nextOn ?? "").localeCompare(b.nextOn ?? "")),
      }),
      "equipment.station.status": operation({
        input: z.object({ workcenters: z.array(IN.id).max(1_000).default([]) }),
        run: ({ workcenters }) => {
          const asked = new Set(workcenters);
          return cards(
            "o.status <> 'inactive' AND t.workcenter_id IS NOT NULL"
          ).flatMap((row) => {
            const station = row.workcenter_id as string;
            if (asked.size > 0 && !asked.has(station)) return [];
            const state = equipment.stateOf(
              row,
              row.object_status,
              equipment.plansOf(row)
            );
            return (["faulty", "due"] as readonly EquipmentState[]).includes(
              state
            )
              ? [
                  {
                    workcenter: station,
                    equipment: row.id,
                    name: row.name,
                    state,
                  },
                ]
              : [];
          });
        },
      }),
      "equipment.maintenance.complete": operation({
        input: z.object({
          plan: IN.id,
          doneOn: IN.day,
          /** Blank: what the counter shows now. */
          meter: z.number().int().min(0).max(1e9).nullable().default(null),
          work: told("Yapılan işi yazın."),
          by: z.string().trim().max(100).default(""),
        }),
        write: true,
        run: ({ by, doneOn, meter, plan: id, work }) => {
          const { objectId } = plan(id);
          if (doneOn > clock.today())
            refuse("INVALID", "Bakım ileri bir güne yazılmaz.", {
              field: "doneOn",
            });
          const [row] = rows.list({
            where: "object_id = ?",
            params: [objectId],
          });
          const done = asset.plans.complete({
            ruleId: id as PlanRuleId,
            doneOn,
            meter: meter ?? equipment.meterOf(row as EquipmentRow),
            note: by === "" ? work : `${work} (${by})`,
          });
          return { id: done.id };
        },
      }),
      "equipment.maintenance.cancel": operation({
        input: z.object({ completion: IN.id, reason: told("Nedenini yazın.") }),
        write: true,
        run: ({ completion, reason }) => ({
          id: asset.plans.voidCompletion(completion as never, reason).id,
        }),
      }),
      "equipment.breakdown.fix": operation({
        input: z.object({
          breakdown: IN.id,
          at: z.iso.datetime().optional(),
          work: told("Yapılan işi yazın."),
          by: z.string().trim().max(100).default(""),
        }),
        undo: "Arızayı giderme",
        run: ({ at = clock.now(), breakdown: id, by, work }) => {
          const row =
            breakdowns.get(id) ?? refuse("NOT_FOUND", "Arıza bulunamadı.");
          if (row.fixed_at !== null)
            refuse("WRONG_STATUS", `${row.code} zaten giderildi.`);
          if (
            Date.parse(at) < Date.parse(row.reported_at) ||
            Date.parse(at) > Date.parse(clock.now())
          )
            refuse(
              "INVALID",
              "Giderildiği an, arızanın başladığı an ile şimdi arasında olmalı.",
              { field: "at" }
            );
          breakdowns.update(id, row.version, {
            fixed_at: at,
            work_done: work,
            fixed_by: by,
          });
          keepStatus(row.equipment_id);
          return faults.get(id);
        },
      }),
    }),
  };
};

export { equipmentModule };
