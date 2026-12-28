import {
  LABEL_SIZES,
  PACKAGE,
  RECALL,
} from "@handijitcom/engine-manufacturing-and-erp";
import { uniqueKey } from "@handijitcom/data";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  operation,
  operationTable,
  tableRecord,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import { said } from "../goods";
import { IN, labelsOn, refuse, stepsOnly, wordsOf } from "../kit";
import type { Labels } from "../labels";
import { heldOf } from "../lots";
import type { LotRules } from "../lots";
import { why } from "../order-form";
import type { PackageRow, Packages } from "../packages";
import { MFG_TABLE } from "../schema";
import type { Trace } from "../trace";
import { DEEPEST } from "../trace";
import type { MfgWorld, StoredRow } from "../world";

const RECALL_SOURCE = "mfg.recall";
const inPackage = z.object({ package: IN.id });
const inRecall = z.object({ recall: IN.id });

type RecallRow = StoredRow & {
  readonly code: string;
  readonly origin_lot_id: string;
  readonly reason: string;
  readonly closed_at: string | null;
};

type TraceParts = {
  readonly labels: Labels;
  readonly lots: LotRules;
  readonly packages: Packages;
  readonly trace: Trace;
};

/** `trace`: the boxes goods ship in, a lot's family tree and the recalls. */
const traceModule = (
  world: MfgWorld,
  { labels, lots, packages, trace }: TraceParts
): OperationTable => {
  const { clock, data, headOf, nextCode, operations, product, read, store } =
    world;

  // --- Koli -------------------------------------------------------------------------------
  const boxes = store<PackageRow>("package");
  const boxLines = store("package_line");
  const table = tableRecord(data, {
    table: MFG_TABLE.package,
    select:
      "t.code, t.kind, t.parent_id AS parent, t.status, d.number AS shipment_number, c.name AS contact_name",
    joins: `LEFT JOIN commercialdocument_document d ON d.id = t.shipment_document_id
      LEFT JOIN party_account a ON a.id = d.account_id LEFT JOIN party_contact c ON c.id = a.contact_id`,
    name: "t.code",
    keys: { code: "code_key" },
    sorts: { code: "t.code" },
    filters: { status: "t.status", kind: "t.kind" },
    write: ({ previous, value }) => {
      const parent = (value("parent") ?? null) as string | null;
      const kind = value("kind") as PackageRow["kind"];
      if (previous !== null && previous["status"] !== "open")
        refuse("WRONG_STATUS", "Kapatılan koli değişmez. Önce yeniden açın.");
      if (parent !== null) {
        if (kind === "pallet")
          refuse("INVALID", "Palet başka bir paletin üstüne konmaz.", {
            field: "parent",
          });
        const pallet = packages.get(parent);
        if (pallet.kind !== "pallet" || pallet.status !== "open")
          refuse("INVALID", "Açık bir palet seçin.", { field: "parent" });
      }
      const code = previous === null ? nextCode("package", "KL") : null;
      return {
        ...(code === null ? {} : { code, code_key: uniqueKey(code) }),
        kind,
        parent_id: parent,
      };
    },
    canRemove: ({ id, status }) => {
      if (status !== "open" || packages.linesOf([id]).length > 0)
        refuse(
          "WRONG_STATUS",
          "Yalnız açık ve boş koli silinir. Önce içindekileri çıkarın."
        );
      if (boxes.list({ where: "parent_id = ?", params: [id] }).length > 0)
        refuse("WRONG_STATUS", "Paletin üstünde koli var. Önce onları alın.");
    },
  });
  type Rows = ReturnType<RecordService["list"]>["rows"];
  const withContents = (rows: Rows): Rows => {
    const lines = packages.linesOf(rows.map(({ id }) => id));
    return rows.map((row) => ({
      ...row,
      contents:
        lines
          .filter((line) => line.package === row.id)
          .map((line) => `${line.name} ${said(line.quantity, line)}`)
          .join(", ") || null,
    }));
  };
  const service: RecordService = {
    ...table,
    list: (query) => {
      const page = table.list(query);
      return { ...page, rows: withContents(page.rows) };
    },
    get: (id) => {
      const row = table.get(id);
      return row === null ? null : (withContents([row])[0] as typeof row);
    },
  };
  const openBox = (id: string): PackageRow => {
    const row = packages.get(id);
    if (row.status !== "open")
      refuse("WRONG_STATUS", `${row.code} kapalı. Önce yeniden açın.`);
    return row;
  };
  /** What a label in a box says: a lot by its number, else a product by its code. */
  const readCode = (
    code: string
  ): { readonly product: string; readonly lot: string | null } => {
    const found = read.all<{ product: string; lot: string }>(
      `SELECT l.product_id AS product, l.id AS lot FROM stock_lot l
        WHERE l.lot_key = ? AND l.deleted_at IS NULL LIMIT 2`,
      uniqueKey(code)
    );
    if (found.length > 1)
      refuse(
        "CONFLICT",
        `${code} numarası birden çok ürünün lotunda var. Lotu listeden seçin.`,
        { field: "code" }
      );
    const [lot] = found;
    if (lot !== undefined) return lot;
    const card = product.barcodes.lookup(code);
    if (!card.found)
      return refuse("NOT_FOUND", `${code} bulunamadı.`, { field: "code" });
    return { product: card.productId, lot: null };
  };

  // --- Geri çağırma -----------------------------------------------------------------------
  const recalls = store<RecallRow>("recall");
  const recallView = tableView(data, {
    table: MFG_TABLE.recall,
    select: `t.code, t.origin_lot_id AS lot, l.lot_no, p.name AS product_name, t.reason, t.opened_at, t.closed_at,
      NULLIF(t.resolution, '') AS resolution, t.closed_at IS NULL AS is_open`,
    joins:
      "JOIN stock_lot l ON l.id = t.origin_lot_id JOIN product_product p ON p.id = l.product_id",
    booleans: ["is_open"],
    search: `(t.search || ' ' || ${wordsOf("l.lot_key")} || ' ' || p.search)`,
    name: "t.code",
    sorts: { code: "t.code" },
    filters: {
      open: (value) => ({
        sql: `(t.closed_at IS NULL) = ?`,
        params: [value === true ? 1 : 0],
      }),
    },
  });
  const recall = (id: string): RecallRow =>
    recalls.get(id) ?? refuse("NOT_FOUND", "Geri çağırma bulunamadı.");
  const openRecall = (id: string): RecallRow => {
    const row = recall(id);
    if (row.closed_at !== null)
      refuse("WRONG_STATUS", "Bu geri çağırma kapatılmış.");
    return row;
  };
  /** The lots a recall is about as they stand now, and where they went. */
  const reachOf = (lot: string) => {
    const reached = trace.forwardLots(lot);
    return {
      lots: read.all<{ readonly id: string; readonly state: string }>(
        `SELECT l.id, l.lot_no AS lotNo, l.status AS state, p.id AS product, p.name, u.symbol AS unit,
            ${heldOf("l.id")} AS quantity
          FROM stock_lot l JOIN product_product p ON p.id = l.product_id
          JOIN product_unit u ON u.id = p.base_unit_id
          WHERE l.id IN (SELECT value FROM json_each(?)) ORDER BY l.id <> ?, p.name_sort, l.lot_key`,
        JSON.stringify(reached),
        lot
      ),
      shipments: trace.shipmentsOf(reached),
    };
  };

  return {
    ...world.record(PACKAGE as never, service),
    ...world.record(
      RECALL as never,
      stepsOnly(
        recallView,
        "Geri çağırma, lotun sayfasından Geri çağır ile açılır."
      )
    ),
    ...operationTable(operations, "trace", {
      "trace.genealogy": operation({
        input: z.object({
          lot: IN.id,
          direction: z.enum(["back", "forward"]),
          depth: z.number().int().min(1).max(DEEPEST).default(5),
        }),
        run: ({ depth, direction, lot }) => {
          lots.require(lot);
          const nodes = trace.tree(lot, direction, depth);
          return {
            nodes,
            shipments:
              direction === "back"
                ? []
                : trace.shipmentsOf([
                    ...new Set(nodes.flatMap((node) => node.lot ?? [])),
                  ]),
          };
        },
      }),
      "trace.package.detail": operation({
        input: inPackage,
        run: ({ package: id }) => {
          packages.get(id);
          return {
            lines: packages.linesOf([id]),
            boxes: withContents(
              boxes.list({
                where: "parent_id = ?",
                params: [id],
                orderBy: "code",
              }) as unknown as Rows
            ),
          };
        },
      }),
      "trace.package.scanIn": operation({
        input: inPackage.extend({
          /** What was read; a lot or a product picked from a list comes instead. */
          code: z.string().trim().max(200).default(""),
          product: IN.id.nullable().default(null),
          lot: IN.id.nullable().default(null),
          quantity: IN.quantity,
        }),
        undo: "Koliye ekleme",
        run: ({ code, lot, package: id, product: picked, quantity }) => {
          openBox(id);
          const found =
            picked === null ? readCode(code) : { product: picked, lot };
          const head = headOf(found.product);
          if (head.isLotTracked && found.lot === null)
            refuse(
              "INVALID",
              `${head.name} lotla izleniyor: lotunun barkodunu okutun.`,
              { field: "lot" }
            );
          // A best-before date is answered for when the box is shipped.
          if (found.lot !== null)
            lots.check({ head, lot: found.lot, reason: "koli" });
          const same = packages
            .linesOf([id])
            .find(
              (line) => line.product === found.product && line.lot === found.lot
            );
          if (same === undefined)
            boxLines.insert({
              package_id: id,
              product_id: found.product,
              lot_id: found.lot,
              qty: quantity,
            });
          else
            boxLines.update(same.id, same.version, {
              qty: same.quantity + quantity,
            });
          return service.get(id);
        },
      }),
      "trace.package.removeLine": operation({
        input: z.object({ line: IN.id }),
        undo: "Koliden çıkarma",
        run: ({ line: id }) => {
          const line =
            boxLines.get(id) ?? refuse("NOT_FOUND", "Satır bulunamadı.");
          const { id: box } = openBox(line["package_id"] as string);
          boxLines.remove(line.id, line.version);
          return service.get(box);
        },
      }),
      "trace.package.setQuantity": operation({
        input: z.object({ line: IN.id, quantity: IN.quantity }),
        undo: "Kolideki miktarı değiştirme",
        run: ({ line: id, quantity }) => {
          const line =
            boxLines.get(id) ?? refuse("NOT_FOUND", "Satır bulunamadı.");
          const { id: box } = openBox(line["package_id"] as string);
          boxLines.update(line.id, line.version, { qty: quantity });
          return service.get(box);
        },
      }),
      "trace.package.close": operation({
        input: inPackage,
        undo: "Koli kapatma",
        run: ({ package: id }) => {
          const { version } = openBox(id);
          const on = boxes.list({ where: "parent_id = ?", params: [id] });
          const open = on.find(({ status }) => status === "open");
          if (open !== undefined)
            refuse("WRONG_STATUS", `${open.code} açık. Önce onu kapatın.`);
          if (on.length === 0 && packages.linesOf([id]).length === 0)
            refuse("WRONG_STATUS", "Boş koli kapatılmaz.");
          boxes.update(id, version, { status: "closed" });
          return service.get(id);
        },
      }),
      "trace.package.reopen": operation({
        input: inPackage,
        undo: "Koliyi yeniden açma",
        run: ({ package: id }) => {
          const { status, version } = packages.get(id);
          if (status !== "closed")
            refuse("WRONG_STATUS", "Yalnız kapalı koli yeniden açılır.");
          boxes.update(id, version, { status: "open" });
          return service.get(id);
        },
      }),
      "trace.package.labels": operation({
        input: labelsOn(LABEL_SIZES.package),
        run: ({ items, size }) => labels.draw("package", size, items),
      }),
      "trace.recall.open": operation({
        input: z.object({ lot: IN.id, reason: why }),
        undo: "Geri çağırma",
        run: ({ lot, reason }) => {
          lots.require(lot);
          const code = nextCode("recall", "GC");
          const { lots: reached, shipments } = reachOf(lot);
          const { id } = recalls.insert({
            code,
            code_key: uniqueKey(code),
            origin_lot_id: lot,
            reason,
            opened_at: clock.now(),
            // What was known on the day: goods shipped since are read again.
            result_json: JSON.stringify({ lots: reached, shipments }),
          });
          return recallView.get(id);
        },
      }),
      "trace.recall.detail": operation({
        input: inRecall,
        run: ({ recall: id }) => reachOf(recall(id).origin_lot_id),
      }),
      "trace.recall.blockAll": operation({
        input: inRecall,
        write: true,
        run: ({ recall: id }) => {
          const { code, origin_lot_id: origin, reason } = openRecall(id);
          const toBlock = reachOf(origin).lots.filter(
            ({ state }) => state !== "blocked"
          );
          for (const lot of toBlock)
            lots.decide({
              lot: lot.id,
              to: "blocked",
              note: `${code}: ${reason}`,
              source: { type: RECALL_SOURCE, id },
            });
          return { count: toBlock.length };
        },
      }),
      "trace.recall.close": operation({
        input: inRecall.extend({
          resolution: z
            .string()
            .trim()
            .min(1, "Ne yapıldığını yazın.")
            .max(1_000),
        }),
        undo: "Geri çağırmayı kapatma",
        run: ({ recall: id, resolution }) => {
          const { version } = openRecall(id);
          recalls.update(id, version, { closed_at: clock.now(), resolution });
          return recallView.get(id);
        },
      }),
    }),
  };
};

export { traceModule };
