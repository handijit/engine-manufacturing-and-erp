import type { ObjectId, PlanView } from "@handijitcom/domain-asset";
import { planStatusOf } from "@handijitcom/domain-asset";
import type { EquipmentState } from "@handijitcom/engine-manufacturing-and-erp";

import { refuse } from "./kit";
import { ONE } from "./recipes";
import type { MfgWorld, StoredRow } from "./world";

type EquipmentKind = "machine" | "mould";
type EquipmentRow = StoredRow & {
  readonly object_id: string;
  readonly kind: EquipmentKind;
  readonly workcenter_id: string | null;
  readonly cavities: number;
  readonly opening_meter: number;
};
type UsageRow = StoredRow & {
  readonly equipment_id: string;
  readonly strokes: number;
};

/** A service plan with where it stands today, by the counter the engine keeps. */
type ServicePlan = {
  readonly plan: PlanView;
  readonly status: PlanView["status"];
};

type Used = {
  /** The line of the operation's ledger. */
  readonly line: string;
  readonly operation: string;
  readonly station: string;
  /** What the line changed of the minutes the operation ran: less when it takes some back. */
  readonly minutes: number;
};

type Equipment = {
  /** The two types of the object registry, made once for the file. */
  readonly install: () => void;
  readonly typeOf: (kind: EquipmentKind) => string;
  readonly get: (id: string) => EquipmentRow;
  /** Hours of a machine, strokes of a mould. */
  readonly meterOf: (row: EquipmentRow) => number;
  readonly plansOf: (row: EquipmentRow) => readonly ServicePlan[];
  /** What it shows, by the most pressing of its facts. */
  readonly stateOf: (
    row: EquipmentRow,
    status: string,
    plans: readonly ServicePlan[]
  ) => EquipmentState;
  /** What stands broken or due for its service at stations; at any of them when none is named. */
  readonly pressingAt: (stations: readonly string[]) => readonly {
    readonly workcenter: string;
    readonly equipment: string;
    readonly name: string;
    readonly state: "due" | "faulty";
  }[];
  /** An operation ran or counted pieces: the machines and the mould of its station wore. */
  readonly used: (input: Used & { readonly quantity: number }) => void;
  /** A line of the operation's ledger was taken back by another (`by`): so is the wear. */
  readonly givenBack: (input: Used & { readonly by: string }) => void;
  /** The wear before a day nobody keeps any more goes into what the counter began with. */
  readonly settle: (ids: readonly string[]) => void;
};

const TYPES: Readonly<
  Record<
    EquipmentKind,
    { readonly name: string; readonly meterUnit: "hour" | "reading" }
  >
> = {
  machine: { name: "Makine", meterUnit: "hour" },
  mould: { name: "Kalıp", meterUnit: "reading" },
};
const PRESSING: readonly PlanView["status"][] = ["overdue", "due", "upcoming"];

/** The machines and the moulds: what wears them, their counters and their service plans. */
const createEquipment = ({
  asset,
  clock,
  read,
  store,
}: Pick<MfgWorld, "asset" | "clock" | "read" | "store">): Equipment => {
  const equipment = store<EquipmentRow>("equipment");
  const usage = store<UsageRow>("equipment_usage");
  const get: Equipment["get"] = (id) =>
    equipment.get(id) ?? refuse("NOT_FOUND", "Makine ya da kalıp bulunamadı.");
  const meterOf: Equipment["meterOf"] = ({ id, kind, opening_meter: from }) => {
    const { minutes, strokes } = read.one<{ minutes: number; strokes: number }>(
      `SELECT IFNULL(SUM(run_min), 0) AS minutes, IFNULL(SUM(strokes), 0) AS strokes
        FROM mfg_equipment_usage WHERE equipment_id = ?`,
      id
    ) as { minutes: number; strokes: number };
    return from + (kind === "machine" ? Math.floor(minutes / 60) : strokes);
  };
  /** Writes the counter to the object's own readings, which the service plans forecast from. */
  const keepReading = (id: string): void => {
    const row = get(id);
    const object = row.object_id as ObjectId;
    const meter = meterOf(row);
    let last = asset.meters.last(object);
    while (last !== null && last.value > meter) {
      asset.meters.void(last.id, "Üretim kaydı geri alındı");
      last = asset.meters.last(object);
    }
    if ((last?.value ?? row.opening_meter) < meter)
      asset.meters.post({ objectId: object, at: clock.now(), value: meter });
  };
  const at = (station: string): readonly EquipmentRow[] =>
    equipment.list({
      where: `workcenter_id = ? AND object_id IN
        (SELECT id FROM asset_object WHERE status IN ('active', 'faulty'))`,
      params: [station],
    });
  const wear = (
    equipmentId: string,
    line: string,
    values: { run_min?: number; strokes?: number; reverses_id?: string }
  ): void => {
    usage.insert({
      equipment_id: equipmentId,
      operation_log_id: line,
      ...values,
    });
    keepReading(equipmentId);
  };
  /** The minutes an operation gave its machines, changed as its ledger was. */
  const ran = ({ line, minutes, operation, station }: Used): void => {
    if (minutes > 0)
      for (const { id, kind } of at(station))
        if (kind === "machine") wear(id, line, { run_min: minutes });
    if (minutes < 0)
      for (const { id, given } of read.all<{ id: string; given: number }>(
        `SELECT u.equipment_id AS id, SUM(u.run_min) AS given FROM mfg_equipment_usage u
          JOIN mfg_operation_log g ON g.id = u.operation_log_id
          WHERE g.operation_id = ? GROUP BY u.equipment_id HAVING SUM(u.run_min) > 0`,
        operation
      ))
        wear(id, line, { run_min: Math.max(minutes, -given) });
  };

  const service: Equipment = {
    install: () => {
      for (const [code, type] of Object.entries(TYPES))
        asset.objectTypes.define(`mfg.${code}`, type);
    },
    typeOf: (kind) =>
      (asset.objectTypes.getByCode(`mfg.${kind}`) as { id: string }).id,
    get,
    meterOf,
    settle: (ids) => {
      for (const id of ids) {
        const row = get(id);
        const last = asset.meters.last(row.object_id as ObjectId)?.value ?? 0;
        const lost = last - meterOf(row);
        if (lost > 0)
          equipment.update(id, row.version, {
            opening_meter: row.opening_meter + lost,
          });
      }
    },
    plansOf: (row) => {
      const meter = meterOf(row);
      const today = clock.today();
      return asset.plans
        .list(row.object_id as ObjectId, { today })
        .map((plan) => {
          const { nextMeter } = plan.state;
          return {
            plan,
            status: planStatusOf(
              {
                ...plan.state,
                meterDue: nextMeter !== null && meter >= nextMeter,
              },
              plan.active,
              today
            ),
          };
        });
    },
    stateOf: ({ kind, workcenter_id: station }, status, plans) => {
      if (status === "inactive") return "retired";
      if (status === "faulty") return "faulty";
      const pressing = PRESSING.find((wanted) =>
        plans.some((plan) => plan.status === wanted)
      );
      if (pressing !== undefined)
        return pressing === "upcoming" ? "upcoming" : "due";
      return kind === "mould" && station === null ? "shelf" : "working";
    },
    used: ({ quantity, ...input }) => {
      ran(input);
      if (quantity > 0)
        for (const { cavities, id, kind } of at(input.station))
          if (kind === "mould")
            wear(id, input.line, {
              strokes: Math.ceil(quantity / (ONE * cavities)),
            });
    },
    givenBack: ({ by, line, ...input }) => {
      ran({ ...input, line: by });
      for (const row of usage.list({
        where: "operation_log_id = ? AND strokes > 0",
        params: [line],
      }))
        wear(row.equipment_id, by, {
          strokes: -row.strokes,
          reverses_id: row.id,
        });
    },
    pressingAt: (stations) =>
      read
        .all<
          EquipmentRow & {
            readonly name: string;
            readonly object_status: string;
            readonly workcenter_id: string;
          }
        >(
          `SELECT t.*, o.name, o.status AS object_status FROM mfg_equipment t
            JOIN asset_object o ON o.id = t.object_id
            WHERE t.deleted_at IS NULL AND o.status <> 'inactive' AND t.workcenter_id IS NOT NULL
              AND (?1 = '[]' OR t.workcenter_id IN (SELECT value FROM json_each(?1)))
            ORDER BY o.code_key`,
          JSON.stringify(stations)
        )
        .flatMap((row) => {
          const state = service.stateOf(
            row,
            row.object_status,
            service.plansOf(row)
          );
          return state === "faulty" || state === "due"
            ? [
                {
                  workcenter: row.workcenter_id,
                  equipment: row.id,
                  name: row.name,
                  state,
                },
              ]
            : [];
        }),
  };
  return service;
};

export type { Equipment, EquipmentKind, EquipmentRow, ServicePlan };
export { createEquipment };
