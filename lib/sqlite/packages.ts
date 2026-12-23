import { refuse } from "./kit";
import type { MfgWorld, StoredRow } from "./world";

type PackageRow = StoredRow & {
  readonly code: string;
  readonly kind: "box" | "pallet";
  readonly parent_id: string | null;
  readonly status: "closed" | "open" | "shipped";
  readonly shipment_document_id: string | null;
};
type PackageLine = {
  readonly id: string;
  readonly version: number;
  readonly package: string;
  readonly product: string;
  readonly name: string;
  readonly unit: string;
  readonly lot: string | null;
  readonly lotNo: string | null;
  readonly quantity: number;
};

type Packages = {
  readonly get: (id: string) => PackageRow;
  /** What is in each of these packages. */
  readonly linesOf: (packages: readonly string[]) => readonly PackageLine[];
  /** The packages of a shipment with their contents. */
  readonly of: (shipment: string) => readonly {
    readonly id: string;
    readonly code: string;
    readonly kind: string;
    readonly parent: string | null;
    readonly lines: readonly PackageLine[];
  }[];
  /**
   * The contents of the packages to be shipped, a pallet with the boxes on it, and the step that
   * marks them as gone. One that is open, empty or gone already is refused.
   */
  readonly toShip: (packages: readonly string[]) => {
    readonly lines: readonly {
      readonly product: string;
      readonly lot: string | null;
      readonly quantity: number;
    }[];
    readonly ship: (shipment: string) => void;
  };
  /** Brings the packages of a cancelled shipment back, closed as they were. */
  readonly takeBack: (shipment: string) => void;
};

/** The boxes and pallets goods are shipped in. */
const createPackages = ({
  read,
  store,
}: Pick<MfgWorld, "read" | "store">): Packages => {
  const packages = store<PackageRow>("package");
  const get: Packages["get"] = (id) =>
    packages.get(id) ?? refuse("NOT_FOUND", "Koli bulunamadı.");
  const linesOf: Packages["linesOf"] = (ids) =>
    read.all<PackageLine>(
      `SELECT l.id, l.version, l.package_id AS package, l.product_id AS product, p.name, u.symbol AS unit,
          l.lot_id AS lot, b.lot_no AS lotNo, l.qty AS quantity
        FROM mfg_package_line l JOIN product_product p ON p.id = l.product_id
        JOIN product_unit u ON u.id = p.base_unit_id LEFT JOIN stock_lot b ON b.id = l.lot_id
        WHERE l.package_id IN (SELECT value FROM json_each(?)) AND l.deleted_at IS NULL
        ORDER BY p.name_sort, b.lot_key, l.id`,
      JSON.stringify(ids)
    );
  const onPallet = (id: string): readonly PackageRow[] =>
    packages.list({ where: "parent_id = ?", params: [id], orderBy: "code" });
  const shippedWith = (shipment: string): readonly PackageRow[] =>
    packages.list({
      where: "shipment_document_id = ?",
      params: [shipment],
      orderBy: "code",
    });
  return {
    get,
    linesOf,
    of: (shipment) => {
      const rows = shippedWith(shipment);
      const lines = linesOf(rows.map(({ id }) => id));
      return rows.map(({ code, id, kind, parent_id: parent }) => ({
        id,
        code,
        kind,
        parent,
        lines: lines.filter((line) => line.package === id),
      }));
    },
    toShip: (ids) => {
      const all = new Map(
        ids
          .map(get)
          .flatMap((row) =>
            [row, ...onPallet(row.id)].map((each) => [each.id, each] as const)
          )
      );
      for (const { code, status } of all.values())
        if (status !== "closed")
          refuse(
            "WRONG_STATUS",
            status === "open"
              ? `${code} henüz kapatılmadı. Önce kapatın.`
              : `${code} zaten sevk edilmiş.`,
            { field: "packages" }
          );
      return {
        lines: linesOf([...all.keys()]).map(({ lot, product, quantity }) => ({
          lot,
          product,
          quantity,
        })),
        ship: (shipment) => {
          for (const { id, version } of all.values())
            packages.update(id, version, {
              status: "shipped",
              shipment_document_id: shipment,
            });
        },
      };
    },
    takeBack: (shipment) => {
      for (const { id, version } of shippedWith(shipment))
        packages.update(id, version, {
          status: "closed",
          shipment_document_id: null,
        });
    },
  };
};

export type { PackageRow, Packages };
export { createPackages };
