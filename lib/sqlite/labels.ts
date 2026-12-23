import type { LABEL_SIZES } from "@handijitcom/engine-manufacturing-and-erp";
import {
  labelOf,
  PACKAGE_KIND_OPTIONS,
} from "@handijitcom/engine-manufacturing-and-erp";
import { renderLabelsHtml } from "@handijitcom/print";
import type { LabelItem, LabelPage, LabelTemplate } from "@handijitcom/print";

import { said } from "./goods";
import type { Packages } from "./packages";
import type { PaperReader } from "./outputs/reader";
import type { MfgWorld } from "./world";

type LabelKind = keyof typeof LABEL_SIZES;
/** A sheet of labels ready to print (app-kit's `Printouts.show`). */
type LabelSheet = {
  readonly title: string;
  readonly html: string;
  readonly widthMm: number;
  readonly heightMm: number;
};
type Asked = { readonly id: string; readonly copies: number };

type Labels = {
  /** The labels of lots or packages on a size of their kind; `A4` is a sheet of fourteen. */
  readonly draw: (
    kind: LabelKind,
    size: string,
    asked: readonly Asked[]
  ) => LabelSheet;
};

const TITLES = { lot: "Lot etiketi", package: "Koli etiketi" } as const;
/** The label sheet sold everywhere: 14 of 99,1 × 38,1 mm on A4, two a row. */
const SHEET = {
  width: 210,
  height: 297,
  columns: 2,
  rows: 7,
  left: 4.65,
  top: 15.15,
  stepX: 101.6,
  cell: [99.1, 38.1],
} as const;
const MARGIN = 2.5;
/** The contents a package's label names; the rest are counted. */
const NAMED = { small: 2, tall: 12 } as const;

type Box = readonly [x: number, y: number, width: number, height: number];
/** Draws one label inside a box; `field` names its values on the page. */
type Drawing = (box: Box, field: (name: string) => string) => LabelItem[];

const words = (
  id: string,
  text: string,
  [x, y, width, height]: Box,
  fontSize: number,
  { bold = false, maxLines = 1 } = {}
): LabelItem => ({
  type: "text",
  id,
  text,
  x,
  y,
  width,
  height,
  fontSize,
  bold,
  align: "left",
  maxLines,
});

/** The name, the details under it and the bars, in shares of the label's height. */
const drawLabel =
  (tall: boolean): Drawing =>
  ([x, y, width, height], field) => {
    const inner = width - 2 * MARGIN;
    const at = (top: number, share: number): Box => [
      x + MARGIN,
      y + height * top,
      inner,
      height * share,
    ];
    const size = (points: number): number =>
      Math.round(points * Math.min(1.4, height / 40) * 10) / 10;
    return [
      words(field("name"), `{${field("name")}}`, at(0.05, 0.22), size(11), {
        bold: true,
        maxLines: 2,
      }),
      words(
        field("detail"),
        `{${field("detail")}}`,
        at(0.29, tall ? 0.46 : 0.28),
        size(8),
        { maxLines: tall ? NAMED.tall + 1 : 3 }
      ),
      {
        type: "barcode",
        id: field("bars"),
        symbology: "code128",
        value: `{${field("code")}}`,
        showText: true,
        x: x + MARGIN,
        y: y + height * (tall ? 0.78 : 0.6),
        width: inner,
        height: height * (tall ? 0.18 : 0.35),
      },
    ];
  };

/** One label a page, or fourteen on each A4 sheet. */
const layOut = (
  size: string,
  pages: readonly LabelPage[]
): {
  readonly template: LabelTemplate;
  readonly pages: readonly LabelPage[];
} => {
  if (size !== "A4") {
    const [widthMm, heightMm] = size.split("x").map(Number) as [number, number];
    return {
      template: {
        widthMm,
        heightMm,
        items: drawLabel(heightMm > widthMm)(
          [0, 0, widthMm, heightMm],
          (name) => name
        ),
      },
      pages,
    };
  }
  const count = SHEET.columns * SHEET.rows;
  const all = pages.flatMap(({ copies, data }) =>
    Array.from({ length: copies }, () => data)
  );
  const [width, height] = SHEET.cell;
  return {
    template: {
      widthMm: SHEET.width,
      heightMm: SHEET.height,
      items: Array.from({ length: count }, (_, place) =>
        drawLabel(false)(
          [
            SHEET.left + (place % SHEET.columns) * SHEET.stepX,
            SHEET.top + Math.floor(place / SHEET.columns) * height,
            width,
            height,
          ],
          (name) => `${name}${String(place)}`
        )
      ).flat(),
    },
    pages: Array.from(
      { length: Math.ceil(all.length / count) },
      (_, sheet) => ({
        copies: 1,
        data: Object.fromEntries(
          all
            .slice(sheet * count, (sheet + 1) * count)
            .flatMap((data, place) =>
              Object.entries(data).map(([name, value]) => [
                `${name}${String(place)}`,
                value,
              ])
            )
        ),
      })
    ),
  };
};

const dayOf = (day: unknown): string =>
  String(day).split("-").reverse().join(".");

/** The labels of the lots and of the packages goods ship in. */
const createLabels = (
  { read, stylesheet }: Pick<MfgWorld, "read" | "stylesheet">,
  { expiryName, need }: PaperReader,
  { packages }: { readonly packages: Packages }
): Labels => {
  const lotData = (id: string) => {
    const lot = need("lot", id);
    const madeOn = lot["produced_on"];
    return {
      name: lot["product_name"] as string,
      code: lot["lot_no"] as string,
      detail: [
        lot["expires_on"] === null
          ? ""
          : `${expiryName(lot)}: ${dayOf(lot["expires_on"])}`,
        madeOn === null
          ? `Geliş: ${dayOf(lot["came_on"])}`
          : `Üretim: ${dayOf(madeOn)}`,
        (lot["supplier_name"] ?? "") as string,
      ]
        .filter(Boolean)
        .join("\n"),
    };
  };
  const packageData = (id: string, named: number) => {
    const { code, kind } = packages.get(id);
    const inside = read
      .all<{ id: string }>(
        "SELECT id FROM mfg_package WHERE parent_id = ? AND deleted_at IS NULL ORDER BY code",
        id
      )
      .map((box) => box.id);
    const lines = packages.linesOf([id, ...inside]);
    const rest = lines.length - named;
    return {
      name: `${labelOf(PACKAGE_KIND_OPTIONS, kind)}${inside.length === 0 ? "" : ` · ${String(inside.length)} koli`}`,
      code,
      detail: [
        ...lines
          .slice(0, named)
          .map(({ lotNo, name, quantity, unit }) =>
            [name, lotNo, said(quantity, { unit })].filter(Boolean).join(" · ")
          ),
        rest > 0 ? `ve ${String(rest)} satır daha` : "",
      ]
        .filter(Boolean)
        .join("\n"),
    };
  };
  return {
    draw: (kind, size, asked) => {
      const named = size === "100x150" ? NAMED.tall : NAMED.small;
      const { pages, template } = layOut(
        size,
        asked.map(({ copies, id }) => ({
          copies,
          data: kind === "lot" ? lotData(id) : packageData(id, named),
        }))
      );
      return {
        title: TITLES[kind],
        widthMm: template.widthMm,
        heightMm: template.heightMm,
        html: renderLabelsHtml(template, pages, { css: stylesheet }),
      };
    },
  };
};

export type { Labels, LabelSheet };
export { createLabels };
