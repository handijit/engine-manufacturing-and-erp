import type { SampleRow, SampleTools, Values } from "./tools";
import { UNIT } from "./tools";

/** `name: [unit, price in lira, critical level, whether it keeps lots, whether it wears out]`. */
type Material = readonly [
  unit: string,
  price: number,
  critical: number,
  kind?: "lot" | "dated",
];

const RAW: Readonly<Record<string, Material>> = {
  "Meşe kereste": ["m", 185, 150, "lot"],
  "Kayın kereste": ["m", 96, 120, "lot"],
  "MDF 18 mm": ["m²", 310, 20, "lot"],
  "Suntalam beyaz 18 mm": ["m²", 265, 40, "lot"],
  "Kontrplak 4 mm": ["m²", 148, 20, "lot"],
  "Döşemelik kumaş": ["m", 220, 25, "lot"],
  "Sünger 5 cm": ["m²", 175, 15, "lot"],
  "PVC kenar bandı": ["m", 6.5, 200],
  "Frenli menteşe": ["adet", 28, 60],
  "Kulp 128 mm": ["adet", 34, 30],
  "Çekmece rayı 45 cm": ["çift", 115, 20],
  "Raf pimi": ["adet", 1.2, 200],
  "Ayar ayağı": ["adet", 7.5, 100],
  "Bağlantı vidası": ["adet", 1.1, 1_000],
  "Dübel 8 mm": ["adet", 0.35, 1_500],
  "Köşe bağlantısı": ["adet", 4.2, 150],
  "Cıvata M8": ["adet", 3.4, 250],
  "Somun M8": ["adet", 1.6, 250],
};
const CONSUMABLES: Readonly<Record<string, Material>> = {
  "Mat vernik": ["lt", 340, 10, "dated"],
  "Astar boya": ["lt", 210, 8, "dated"],
  "Ahşap tutkalı": ["kg", 145, 10, "dated"],
  Tiner: ["lt", 95, 5],
  "Zımpara 120 kum": ["adet", 9, 80],
  "Karton koli": ["adet", 42, 40],
  "Streç film": ["kg", 88, 6],
};
const SEMI = [
  "Masa tablası",
  "Masa ayağı",
  "Sandalye iskeleti",
  "Sandalye oturağı",
  "Dolap gövdesi",
  "Dolap kapağı",
] as const;
const FINISHED: Readonly<Record<string, number>> = {
  "Meşe yemek masası": 14_900,
  "Meşe sandalye": 3_450,
  "İki kapılı dolap": 12_750,
};
/** `[code, name, lira an hour]`. */
const STATIONS = [
  ["KES", "Kesim", 450],
  ["CNC", "CNC", 620],
  ["MNT", "Montaj", 350],
  ["BOY", "Boya", 420],
  ["PKT", "Paketleme", 300],
] as const;

type Recipe = {
  /** How many the recipe is written for: what a station prepares once. */
  readonly batch: number;
  /** `[component, quantity for one, operation, scrap percent]`. */
  readonly of: readonly (readonly [string, number, number, number?])[];
  /** `[operation, station, setup minutes, seconds for one]`. */
  readonly by: readonly (readonly [string, string, number, number])[];
};
const RECIPES: Readonly<Record<string, Recipe>> = {
  "Masa tablası": {
    batch: 20,
    of: [
      ["Meşe kereste", 6.5, 1, 8],
      ["Ahşap tutkalı", 0.25, 1],
      ["Zımpara 120 kum", 2, 2],
    ],
    by: [
      ["Kesim ve yapıştırma", "Kesim", 20, 480],
      ["CNC kenar işleme", "CNC", 15, 360],
    ],
  },
  "Masa ayağı": {
    batch: 80,
    of: [["Meşe kereste", 0.8, 1, 5]],
    by: [
      ["Kesim", "Kesim", 15, 90],
      ["CNC freze", "CNC", 15, 120],
    ],
  },
  "Sandalye iskeleti": {
    batch: 60,
    of: [
      ["Kayın kereste", 3.2, 1, 6],
      ["Dübel 8 mm", 10, 2],
      ["Ahşap tutkalı", 0.05, 2],
    ],
    by: [
      ["Kesim", "Kesim", 15, 120],
      ["CNC freze", "CNC", 15, 150],
    ],
  },
  "Sandalye oturağı": {
    batch: 60,
    of: [
      ["Kontrplak 4 mm", 0.2, 1, 5],
      ["Sünger 5 cm", 0.2, 2, 5],
      ["Döşemelik kumaş", 0.3, 2, 5],
    ],
    by: [
      ["Kesim", "Kesim", 10, 60],
      ["Döşeme", "Montaj", 10, 150],
    ],
  },
  "Dolap gövdesi": {
    batch: 12,
    of: [
      ["Suntalam beyaz 18 mm", 5.5, 1, 10],
      ["Kontrplak 4 mm", 2, 1, 5],
      ["PVC kenar bandı", 14, 2, 3],
      ["Köşe bağlantısı", 8, 2],
    ],
    by: [
      ["Kesim", "Kesim", 20, 720],
      ["CNC delik", "CNC", 15, 420],
    ],
  },
  "Dolap kapağı": {
    batch: 24,
    of: [
      ["MDF 18 mm", 0.9, 1, 8],
      ["PVC kenar bandı", 4.4, 1, 3],
      ["Astar boya", 0.1, 2],
      ["Tiner", 0.02, 2],
    ],
    by: [
      ["Kesim", "Kesim", 15, 240],
      ["Boya", "Boya", 30, 420],
    ],
  },
  "Meşe yemek masası": {
    batch: 15,
    of: [
      ["Masa tablası", 1, 1],
      ["Masa ayağı", 4, 1],
      ["Cıvata M8", 8, 1],
      ["Somun M8", 8, 1],
      ["Ayar ayağı", 4, 1],
      ["Mat vernik", 0.4, 2, 5],
      ["Zımpara 120 kum", 1, 2],
      ["Karton koli", 1, 3],
      ["Streç film", 0.2, 3],
    ],
    by: [
      ["Montaj", "Montaj", 15, 1_080],
      ["Vernik", "Boya", 30, 720],
      ["Paketleme", "Paketleme", 5, 420],
    ],
  },
  "Meşe sandalye": {
    batch: 50,
    of: [
      ["Sandalye iskeleti", 1, 1],
      ["Sandalye oturağı", 1, 1],
      ["Bağlantı vidası", 8, 1],
      ["Mat vernik", 0.12, 2, 5],
      ["Karton koli", 0.5, 3],
      ["Streç film", 0.05, 3],
    ],
    by: [
      ["Montaj", "Montaj", 10, 240],
      ["Vernik", "Boya", 30, 180],
      ["Paketleme", "Paketleme", 5, 90],
    ],
  },
  "İki kapılı dolap": {
    batch: 10,
    of: [
      ["Dolap gövdesi", 1, 1],
      ["Dolap kapağı", 2, 1],
      ["Frenli menteşe", 4, 1],
      ["Kulp 128 mm", 2, 1],
      ["Çekmece rayı 45 cm", 2, 1],
      ["Raf pimi", 8, 1],
      ["Bağlantı vidası", 24, 1],
      ["Karton koli", 2, 2],
      ["Streç film", 0.4, 2],
    ],
    by: [
      ["Montaj", "Montaj", 20, 1_500],
      ["Paketleme", "Paketleme", 5, 480],
    ],
  },
};

const STAFF = [
  ["Ali Usta", "Marangoz ustası"],
  ["Hasan Çetin", "CNC operatörü"],
  ["Zeynep Arı", "Montaj"],
  ["Murat Bal", "Boya ustası"],
  ["Elif Su", "Kalite ve paketleme"],
  ["Cem Uçar", "Bakım ve depo"],
] as const;
/** The firms, by what they are to the workshop. */
const FIRMS = {
  customer: [
    ["Yıldız Mobilya Mağazası", "0532 555 12 34"],
    ["Kafe Çınar", "0533 555 23 45"],
    ["Deniz Otelcilik A.Ş.", "0212 555 34 56"],
    ["Atölye Ev Tasarım", "0535 555 45 67"],
    ["Bahar Anaokulu", "0216 555 56 78"],
  ],
  supplier: [
    ["Orman Kereste Ltd.", "0224 555 10 20"],
    ["Levha Pazarı A.Ş.", "0262 555 20 30"],
    ["Hırdavat Dünyası", "0212 555 30 40"],
    ["Boya ve Kimya Ltd.", "0216 555 40 50"],
  ],
  subcontractor: [["Parlak Boya Atölyesi", "0532 555 60 70"]],
} as const;

type Cards = {
  /** The id of a product, a station, a person, a firm or a reason, by its name. */
  readonly of: (name: string) => string;
  readonly priceOf: (name: string) => number;
  readonly keepsLots: (name: string) => boolean;
};

/** Writes the workshop's cards: goods, stations, recipes, people, firms, plans and machines. */
const writeCards = (tools: SampleTools): Cards => {
  const { add, call, day, plan } = tools;
  const known = new Map<string, string>();
  const keep = (name: string, { id }: SampleRow): void => {
    known.set(name, id);
  };
  const of = (name: string): string => known.get(name) as string;
  const materials = { ...RAW, ...CONSUMABLES };
  const goods = (name: string, values: Values): void => {
    keep(name, add("catalog.product", { name, vat_rate: 2_000, ...values }));
  };
  const material = (
    type: string,
    [name, [unit, price, critical, kind]]: [string, Material]
  ): void => {
    goods(name, {
      type,
      unit,
      critical: critical * UNIT,
      purchase_price: Math.round(price * UNIT),
      ...(kind === undefined
        ? {}
        : {
            lot_tracked: true,
            expiry_kind: kind === "dated" ? "best_before" : "none",
          }),
    });
  };
  const TRACKED = { lot_tracked: true, expiry_kind: "none", unit: "adet" };

  plan(-62, "09:00", () => {
    for (const each of Object.entries(RAW)) material("raw", each);
    for (const each of Object.entries(CONSUMABLES))
      material("consumable", each);
    for (const name of SEMI) goods(name, { type: "semi", ...TRACKED });
    for (const [name, price] of Object.entries(FINISHED))
      goods(name, { type: "finished", sale_price: price * UNIT, ...TRACKED });
    for (const [code, name, rate] of STATIONS)
      keep(
        name,
        add("bom.workcenter", { code, name, hourly_rate: rate * 100 })
      );
    for (const [product, { batch, by, of: parts }] of Object.entries(RECIPES)) {
      const { id, version } = add("bom.bom", {
        product: of(product),
        valid_from: day(-62),
        output_quantity: batch * UNIT,
        components: parts.map(([name, quantity, operation, scrap = 0]) => ({
          product: of(name),
          quantity: Math.round(quantity * batch * UNIT),
          operation,
          scrap: scrap * 100,
        })),
        operations: by.map(([name, station, setup, seconds]) => ({
          name,
          workcenter: of(station),
          setup_minutes: setup,
          unit_seconds: seconds,
        })),
      });
      call("bom.bom.activate", { id, version });
    }
    for (const [name, title] of STAFF)
      keep(name, add("staff.employee", { name, title }));
    for (const [kind, firms] of Object.entries(FIRMS))
      for (const [name, phone] of firms)
        keep(name, add("party.contact", { name, kind, phone }));
    for (const { id, name } of call<{ rows: (SampleRow & { name: string })[] }>(
      "shopfloor.reason:list",
      { limit: 100 }
    ).rows)
      known.set(name, id);
  });

  plan(-61, "09:00", () => {
    const point = (name: string, lower: number, upper: number): Values => ({
      name,
      kind: "measure",
      unit: "mm",
      lower_limit: Math.round(lower * UNIT),
      upper_limit: Math.round(upper * UNIT),
    });
    const look = (name: string): Values => ({ name, kind: "attribute" });
    const control = (name: string, product: string, values: Values): void => {
      keep(
        name,
        add("quality.plan", { name, product: of(product), ...values })
      );
    };
    control("Levha giriş kontrolü", "MDF 18 mm", {
      stage: "incoming",
      sample_count: 3,
      points: [point("Kalınlık", 17.8, 18.2), look("Yüzey")],
    });
    control("Sandalye montaj kontrolü", "Meşe sandalye", {
      stage: "in_process",
      operation_name: "Montaj",
      sample_count: 2,
      points: [point("Oturma yüksekliği", 448, 452), look("Sallanmıyor")],
    });
    control("Masa son kontrolü", "Meşe yemek masası", {
      stage: "final",
      sample_count: 2,
      points: [
        point("Uzunluk", 1_598, 1_602),
        look("Vernik"),
        look("Sallanmıyor"),
      ],
    });
    const machine = (name: string, station: string, values: Values): void => {
      keep(
        name,
        add("equipment.equipment", { name, workcenter: of(station), ...values })
      );
    };
    const monthly = (name: string, start: number, months = 1): Values => ({
      name,
      interval: months,
      interval_unit: "month",
      start_on: day(start),
      reminder_days: 7,
    });
    machine("Panel testere", "Kesim", {
      opening_meter: 1_840,
      in_service_on: day(-1_100),
      plans: [
        monthly("Yağlama", -61),
        { name: "Bıçak bileme", meter_every: 60, start_meter: 1_840 },
      ],
    });
    machine("CNC freze", "CNC", {
      opening_meter: 920,
      in_service_on: day(-640),
      plans: [monthly("Mil bakımı", -40, 3)],
    });
    machine("Pnömatik pres", "Montaj", {
      opening_meter: 610,
      in_service_on: day(-900),
    });
    machine("Boya kabini", "Boya", {
      opening_meter: 1_210,
      in_service_on: day(-820),
      plans: [monthly("Filtre değişimi", -61)],
    });
    machine("Kompresör", "Boya", {
      opening_meter: 3_300,
      in_service_on: day(-1_500),
      plans: [{ name: "Yağ değişimi", meter_every: 500, start_meter: 3_300 }],
    });
    machine("Oturak pres kalıbı", "Montaj", {
      kind: "mould",
      opening_meter: 4_880,
      plans: [
        { name: "Kalıp temizliği", meter_every: 250, start_meter: 4_880 },
      ],
    });
    keep(
      "Eski oturak kalıbı",
      add("equipment.equipment", {
        name: "Eski oturak kalıbı",
        kind: "mould",
        opening_meter: 18_400,
        note: "Yedek; yeni kalıp bakımdayken takılır.",
      })
    );
  });

  return {
    of,
    keepsLots: (name) => materials[name]?.[3] !== undefined,
    priceOf: (name) => Math.round((materials[name] as Material)[1] * UNIT),
  };
};

export type { Cards };
export { FINISHED, writeCards };
