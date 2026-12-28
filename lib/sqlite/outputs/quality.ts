import {
  ACTION_STATUS_OPTIONS,
  CONTROL_STAGE_OPTIONS,
  EQUIPMENT_KIND_OPTIONS,
  EQUIPMENT_STATE_OPTIONS,
  INSPECTION_RESULT_OPTIONS,
  labelOf,
  measureText,
  NONCONFORMITY_DECISION_OPTIONS,
  NONCONFORMITY_ORIGIN_OPTIONS,
  NONCONFORMITY_STATUS_OPTIONS,
  OUTPUT,
} from "@handijitcom/engine-manufacturing-and-erp";

import { limitsOf } from "../quality";
import type { MfgWorld } from "../world";
import {
  fields,
  paper,
  paperOutput,
  prose,
  quantity,
  signs,
  table,
} from "./paper";
import type { PaperReader } from "./reader";

type Reading = {
  readonly point: number;
  readonly sample: number;
  readonly name: string;
  readonly kind: "attribute" | "measure";
  readonly unit: string;
  readonly lower: number | null;
  readonly upper: number | null;
  readonly value: number | null;
  readonly ok: boolean | null;
};
type EquipmentDetail = {
  readonly plans: readonly {
    readonly name: string;
    readonly interval: null | {
      readonly every: number;
      readonly unit: "day" | "month";
    };
    readonly meterEvery: number | null;
  }[];
  readonly completions: readonly { readonly isCancelled: boolean }[];
};

const INSPECTION = paper(OUTPUT.inspectionReport, [
  fields(
    ["Ürün", "{{control.product_name}}", 2],
    ["Lot", '{{control.lot_no | default:"–"}}'],
    ["Aşama", "{{stage}}"],
    ["Kontrol planı", "{{control.plan_name}}", 2],
    ["Belge", '{{control.paper | default:"–"}}'],
    ["Sonuç", "{{result}}"],
    ["Kontrol eden", '{{control.inspector_name | default:"–"}}', 2],
    ["Kontrol tarihi", '{{control.completed_at | datetime | default:"–"}}', 2]
  ),
  `<div class="hd-section">ÖLÇÜMLER</div>
<table class="hd-table">
<thead><tr><th>Özellik</th><th>Sınır</th>{{#each samples as sample}}<th class="num">{{sample}}. numune</th>{{/each}}</tr></thead>
<tbody>
{{#each points as point}}<tr><td>{{point.name}}</td><td>{{point.limits}}</td>{{#each point.readings as reading}}<td class="num">{{reading}}</td>{{/each}}</tr>
{{/each}}</tbody>
</table>
{{#if control.note}}<p class="hd-note hd-text">{{control.note}}</p>{{/if}}`,
  signs("Kontrol eden", "Onaylayan"),
]);

const FAULT = paper(OUTPUT.nonconformityReport, [
  fields(
    ["Ürün", "{{fault.product_name}}", 2],
    ["Lot", '{{fault.lot_no | default:"–"}}'],
    ["Miktar", quantity("fault.quantity", "fault.unit")],
    ["Nereden çıktı", "{{origin}}"],
    ["Firma", '{{fault.contact_name | default:"–"}}', 2],
    ["Üretim emri", '{{fault.work_order | default:"–"}}'],
    ["Kontrol", '{{fault.inspection | default:"–"}}'],
    ["Açıldı", "{{fault.opened_at | datetime}}", 2],
    ["Durum", "{{status}}"]
  ),
  prose("AÇIKLAMA", '{{fault.description | default:"–"}}'),
  prose(
    "KARAR",
    "{{#if decision}}<strong>{{decision}}</strong> · {{fault.decided_at | datetime}}{{#if fault.paper}} · {{fault.paper}}{{/if}}{{#if fault.decision_note}}<br>{{fault.decision_note}}{{/if}}{{else}}Karar bekliyor.{{/if}}"
  ),
  table(
    "DÜZELTİCİ FAALİYETLER",
    ["actions", "row"],
    [
      { label: "No", value: "{{row.code}}" },
      { label: "Konu", value: "{{row.subject}}" },
      { label: "Sorumlu", value: "{{row.owner}}" },
      { label: "Son gün", value: "{{row.due_on | day}}" },
      { label: "Durum", value: "{{row.status}}" },
    ],
    "Düzeltici faaliyet açılmadı."
  ),
  signs("Hazırlayan", "Kararı veren"),
]);

const ACTION = paper(OUTPUT.actionForm, [
  fields(
    ["Konu", "{{action.subject}}", 4],
    ["Uygunsuzluk", '{{fault | default:"–"}}'],
    ["Sorumlu", "{{action.owner_name}}"],
    ["Son gün", "{{action.due_on | day}}"],
    ["Durum", "{{status}}"]
  ),
  ...(
    [
      ["NEDEN", "action.cause"],
      ["YAPILAN", "action.action"],
      ["ETKİNLİK KONTROLÜ", "action.check_note"],
    ] as const
  ).map(
    ([title, value]) =>
      `{{#if ${value}}}${prose(title, `{{${value}}}`)}{{else}}${prose(title, "<br><br><br>")}{{/if}}`
  ),
  fields(
    ["Tamamlandı", '{{action.done_on | day | default:"–"}}', 2],
    ["Etkinliğine bakıldı", '{{action.checked_on | day | default:"–"}}', 2]
  ),
  signs("Sorumlu", "Etkinliği kontrol eden"),
]);

const EQUIPMENT = paper(OUTPUT.equipmentCard, [
  fields(
    ["Ad", "{{card.name}}", 2],
    ["Tür", "{{kind}}"],
    ["Durum", "{{state}}"],
    ["İstasyon", '{{card.workcenter_name | default:"Rafta"}}', 2],
    ["Kullanıma giriş", '{{card.in_service_on | day | default:"–"}}'],
    ["Sayaç", "{{meter}}"]
  ),
  `{{#if card.note}}<p class="hd-note hd-text">{{card.note}}</p>{{/if}}`,
  table(
    "BAKIM PLANLARI",
    ["plans", "plan"],
    [
      { label: "Bakım", value: "{{plan.name}}" },
      { label: "Aralık", value: "{{plan.every}}" },
      { label: "Son yapılan", value: '{{plan.lastOn | day | default:"–"}}' },
      { label: "Sıradaki gün", value: '{{plan.nextOn | day | default:"–"}}' },
      {
        label: "Sıradaki sayaç",
        value: '{{plan.nextMeter | number | default:"–"}}',
        isNumber: true,
      },
    ],
    "Bakım planı yok."
  ),
  table(
    "YAPILAN BAKIMLAR",
    ["completions", "done"],
    [
      { label: "Tarih", value: "{{done.on | day}}" },
      { label: "Bakım", value: "{{done.name}}" },
      {
        label: "Sayaç",
        value: '{{done.meter | number | default:"–"}}',
        isNumber: true,
      },
      { label: "Yapılan iş", value: "{{done.note}}" },
    ],
    "Bakım kaydı yok."
  ),
  table(
    "ARIZALAR",
    ["faults", "row"],
    [
      { label: "No", value: "{{row.code}}" },
      { label: "Bildirildi", value: "{{row.reported_at | datetime}}" },
      { label: "Ne oldu", value: "{{row.description}}" },
      {
        label: "Giderildi",
        value: '{{row.fixed_at | datetime | default:"Açık"}}',
      },
      { label: "Yapılan iş", value: "{{row.work_done}}" },
    ],
    "Arıza kaydı yok."
  ),
]);

const everyOf = ({
  interval,
  meterEvery,
}: EquipmentDetail["plans"][number]): string =>
  [
    interval === null
      ? ""
      : `${String(interval.every)} ${interval.unit === "day" ? "gün" : "ay"}`,
    meterEvery === null ? "" : `${meterEvery.toLocaleString("tr-TR")} sayaç`,
  ]
    .filter(Boolean)
    .join(" ya da ");

/** The papers of a control, a nonconformity, a corrective action and a machine. */
const registerQualityPapers = (
  { outputs, read }: MfgWorld,
  { ask, need }: PaperReader
): void => {
  const codeOf = (record: string) => (id: string) =>
    need(record, id)["code"] as string;

  outputs.register(
    paperOutput(OUTPUT.inspectionReport, {
      template: INSPECTION,
      of: ["control", "product_name"],
      number: codeOf("inspection"),
      data: (id) => {
        const control = need("inspection", id);
        const readings = ask<readonly Reading[]>("quality.inspection.detail", {
          inspection: id,
        });
        return {
          control,
          stage: labelOf(CONTROL_STAGE_OPTIONS, control["stage"] as string),
          result: labelOf(
            INSPECTION_RESULT_OPTIONS,
            control["result"] as string
          ),
          samples: [...new Set(readings.map(({ sample }) => sample))],
          points: readings
            .filter(({ sample }) => sample === 1)
            .map((point) => {
              const its = readings.filter((each) => each.point === point.point);
              const textOf = measureText([
                point.lower,
                point.upper,
                ...its.map(({ value }) => value),
              ]);
              return {
                name: point.name,
                limits:
                  point.kind === "measure"
                    ? limitsOf({
                        lower_limit: point.lower,
                        upper_limit: point.upper,
                        unit: point.unit,
                      })
                    : "Uygun / uygun değil",
                // Blank until it is looked at: the paper is the form to fill in by hand.
                readings: its.map(({ ok, value }) =>
                  value !== null
                    ? `${textOf(value)}${ok === false ? " ✗" : ""}`
                    : ok === null
                      ? ""
                      : ok
                        ? "Uygun"
                        : "Uygun değil"
                ),
              };
            }),
        };
      },
      frozen: (id) => need("inspection", id)["result"] !== "pending",
    })
  );
  outputs.register(
    paperOutput(OUTPUT.nonconformityReport, {
      template: FAULT,
      of: ["fault", "product_name"],
      number: codeOf("nonconformity"),
      data: (id) => {
        const fault = need("nonconformity", id);
        const decision = fault["decision"] as string | null;
        return {
          fault,
          origin: labelOf(
            NONCONFORMITY_ORIGIN_OPTIONS,
            fault["origin"] as string
          ),
          status: labelOf(
            NONCONFORMITY_STATUS_OPTIONS,
            fault["status"] as string
          ),
          decision:
            decision === null
              ? null
              : labelOf(NONCONFORMITY_DECISION_OPTIONS, decision),
          actions: read
            .all<{ id: string }>(
              "SELECT id FROM mfg_corrective_action WHERE nonconformity_id = ? AND deleted_at IS NULL ORDER BY code",
              id
            )
            .map(({ id: action }) => {
              const row = need("corrective_action", action);
              return {
                code: row["code"],
                subject: row["subject"],
                owner: row["owner_name"],
                due_on: row["due_on"],
                status: labelOf(ACTION_STATUS_OPTIONS, row["status"] as string),
              };
            }),
        };
      },
    })
  );
  outputs.register(
    paperOutput(OUTPUT.actionForm, {
      template: ACTION,
      of: ["action", "subject"],
      number: codeOf("corrective_action"),
      data: (id) => {
        const action = need("corrective_action", id);
        const fault = action["nonconformity"] as string | null;
        return {
          action,
          fault: fault === null ? null : codeOf("nonconformity")(fault),
          status: labelOf(ACTION_STATUS_OPTIONS, action["status"] as string),
        };
      },
    })
  );
  outputs.register(
    paperOutput(OUTPUT.equipmentCard, {
      template: EQUIPMENT,
      of: ["card", "name"],
      number: codeOf("equipment"),
      data: (id) => {
        const card = need("equipment", id);
        const { completions, plans } = ask<EquipmentDetail>(
          "equipment.detail",
          { equipment: id }
        );
        const isMould = card["kind"] === "mould";
        return {
          card,
          kind: labelOf(EQUIPMENT_KIND_OPTIONS, card["kind"] as string),
          state: labelOf(EQUIPMENT_STATE_OPTIONS, card["state"] as string),
          meter: `${(card["meter"] as number).toLocaleString("tr-TR")} ${isMould ? "baskı" : "saat"}`,
          plans: plans.map((plan) => ({ ...plan, every: everyOf(plan) })),
          completions: completions.filter(({ isCancelled }) => !isCancelled),
          faults: read
            .all<{ id: string }>(
              "SELECT id FROM mfg_breakdown WHERE equipment_id = ? AND deleted_at IS NULL ORDER BY reported_at DESC",
              id
            )
            .map(({ id: fault }) => need("breakdown", fault)),
        };
      },
    })
  );
};

export { registerQualityPapers };
