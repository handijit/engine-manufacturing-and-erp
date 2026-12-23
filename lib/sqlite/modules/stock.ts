import {
  DISPOSAL_REASON_OPTIONS,
  DISPOSAL_REASONS,
  labelOf,
  LOT,
  LOT_STATES,
  MOVEMENT_KIND_OPTIONS,
  RECEIPT,
  RETURN_REASON_OPTIONS,
  RETURN_REASONS,
  SETTING,
  SUPPLIER_RETURN_PAPER,
  WAREHOUSE,
} from "@handijitcom/engine-manufacturing-and-erp";
import type { Option } from "@handijitcom/engine-manufacturing-and-erp";
import { newId } from "@handijitcom/data";
import type { Price4, Qty4 } from "@handijitcom/decimal";
import type {
  LotId,
  ReasonId,
  ReasonScope,
  WarehouseId,
} from "@handijitcom/domain-stock";
import { STOCK_TABLES } from "@handijitcom/domain-stock/sqlite";
import type { RecordService } from "@handijitcom/engine-kit";
import {
  allOf,
  fieldOf,
  flagClause,
  inClause,
  operation,
  operationTable,
  rangeClause,
  readPage,
  tableView,
} from "@handijitcom/engine-kit/sqlite";
import type { OperationTable } from "@handijitcom/engine-kit/sqlite";
import { z } from "zod";

import type { Goods } from "../goods";
import { IN, refuse, stepsOnly, wordsOf } from "../kit";
import type { LotRules } from "../lots";
import { why } from "../order-form";
import { PAPER_SOURCE, PAPER_SQL, paperView } from "../papers";
import type { Papers, PaperType } from "../papers";
import type { MfgWorld } from "../world";

const COUNT_SOURCE = "mfg.count";
const DISPOSAL_SOURCE = "mfg.disposal";
const inPaper = z.object({ id: IN.id });
const dispatchNo = z.string().trim().max(40);
const oneOf = (values: readonly string[]) =>
  z.enum(values as [string, ...string[]], "Nedenini seçin.");

const LOT_QUANTITY = `(SELECT IFNULL(SUM(b.quantity), 0) FROM stock_balance b
    JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual' WHERE b.lot_key = t.id)`;
/** A lot with nothing left says so, whatever its state was. */
const LOT_STATE = `CASE WHEN ${LOT_QUANTITY} = 0 THEN 'empty'
    WHEN t.status IN ('quarantine', 'blocked') THEN t.status ELSE 'released' END`;

type StockParts = {
  readonly goods: Goods;
  readonly lots: LotRules;
  readonly papers: Papers;
};

/** `stock`: the warehouses, the lots, what came, what went back and what a count put right. */
const stockModule = (
  world: MfgWorld,
  { goods, lots, papers }: StockParts
): OperationTable => {
  const { clock, data, documents, headOf, headsOf, homeOf, nextCode } = world;
  const { operations, product, read, record, settings, stock } = world;

  // --- Depo -------------------------------------------------------------------------------
  const rowOf = (
    row: NonNullable<ReturnType<typeof stock.warehouses.get>>
  ) => ({
    id: row.id as string,
    version: row.version,
    created_at: "",
    updated_at: "",
    deleted_at: null,
    code: row.code,
    name: row.name,
    item_count: row.itemCount,
    value: row.value,
  });
  const warehouses: RecordService = {
    list: ({ limit, offset, search, sort }) => {
      const wanted = search.toLocaleLowerCase("tr-TR");
      const rows = stock.warehouses
        .list()
        .filter(({ code, name }) =>
          `${code} ${name}`.toLocaleLowerCase("tr-TR").includes(wanted)
        )
        .map(rowOf)
        .sort((a, b) => a.name.localeCompare(b.name, "tr"));
      if (sort.direction === "desc") rows.reverse();
      return { rows: rows.slice(offset, offset + limit), total: rows.length };
    },
    get: (id) => {
      const row = stock.warehouses.get(id as WarehouseId);
      return row === null || row.kind === "virtual" ? null : rowOf(row);
    },
    save: ({ id, values, version }, previous) => {
      const value = fieldOf(values, previous);
      return stock.warehouses.save({
        id: id as WarehouseId | null,
        ...(version === null ? {} : { version }),
        code: value("code") as string,
        name: value("name") as string,
      });
    },
    remove: ({ id }) => {
      const used = settings.read(SETTING.warehouses) as Record<string, string>;
      if (Object.values(used).includes(id))
        refuse(
          "WRONG_STATUS",
          "Program bu depoyu kullanıyor, silinemez. Adını değiştirebilirsiniz."
        );
      stock.warehouses.remove(id as WarehouseId);
    },
  };

  // --- Lot --------------------------------------------------------------------------------
  const isExpired = (): string =>
    `(t.expires_on < '${clock.today()}' AND ${LOT_QUANTITY} <> 0)`;
  const lotView = tableView(data, {
    table: STOCK_TABLES.lot,
    select:
      () => `t.lot_no, t.product_id AS product, p.name AS product_name, ${LOT_QUANTITY} AS quantity,
      u.symbol AS unit, ${LOT_STATE} AS state, substr(t.first_in, 1, 10) AS came_on, t.produced_on, t.expires_on,
      (SELECT c.name FROM stock_movement m JOIN commercialdocument_document d ON d.id = m.source_id
        JOIN party_account a ON a.id = d.account_id JOIN party_contact c ON c.id = a.contact_id
        WHERE m.lot_id = t.id AND m.kind = 'receipt' LIMIT 1) AS supplier_name,
      (SELECT o.code FROM mfg_work_order o WHERE o.output_lot_id = t.id LIMIT 1) AS work_order,
      ${isExpired()} AS is_expired`,
    joins:
      "JOIN product_product p ON p.id = t.product_id JOIN product_unit u ON u.id = p.base_unit_id",
    booleans: ["is_expired"],
    search: `(${wordsOf("t.lot_key")} || ' ' || p.search)`,
    name: "t.lot_key",
    keys: { lot_no: "lot_key" },
    sorts: {
      lot_no: "t.lot_key",
      product_name: "p.name_sort",
      came_on: "t.first_in",
      expires_on: "t.expires_on",
    },
    filters: {
      state: (value) => inClause(`(${LOT_STATE})`, value),
      product: "t.product_id",
      expires: (value) => rangeClause("t.expires_on", value),
      expired: (value) => flagClause(isExpired(), value),
    },
  });

  // --- Mal kabul ve iade ------------------------------------------------------------------
  const statusSql = `CASE WHEN ${PAPER_SQL.isCancelled} THEN 'cancelled' ELSE 'posted' END`;
  const receipts = paperView(world, {
    type: "purchase_dispatch",
    select: `t.external_ref AS dispatch_no, ${PAPER_SQL.orderNumber} AS order_number`,
    status: statusSql,
  });
  const returns = paperView(world, {
    type: "supplier_return",
    select: `${PAPER_SQL.dispatchNo} AS dispatch_no`,
    status: statusSql,
  });
  /** The lines of a paper as they moved: with their lots and their warehouses. */
  const movedLines = (id: string, type: PaperType) => {
    papers.get(id, type);
    return read.all(
      `SELECT m.id, p.id AS product, p.code, p.name, u.symbol AS unit, m.quantity, m.unit_cost AS unitCost,
          l.id AS lot, l.lot_no AS lotNo, l.expires_on AS expiresOn, w.name AS warehouse
        FROM stock_movement m JOIN product_variant v ON v.id = m.variant_id
        JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
        JOIN stock_warehouse w ON w.id = m.warehouse_id LEFT JOIN stock_lot l ON l.id = m.lot_id
        WHERE m.source_type = '${PAPER_SOURCE}' AND m.source_id = ? AND m.reverses_id IS NULL ORDER BY m.id`,
      id
    );
  };
  /** The reason's row of the stock ledger, made at its first use. */
  const reasonOf = (
    scope: ReasonScope,
    options: readonly Option[],
    value: string
  ): ReasonId => {
    const name = labelOf(options, value);
    return (
      stock.reasons.list(scope).find((reason) => reason.name === name)?.id ??
      stock.reasons.save({ id: null, scope, name })
    );
  };

  return {
    ...record(WAREHOUSE as never, warehouses),
    ...record(
      LOT as never,
      stepsOnly(
        lotView,
        "Lot, mal kabulle ya da mamul girişiyle açılır; durumu Durumu değiştir ile yazılır."
      )
    ),
    ...record(
      RECEIPT as never,
      stepsOnly(
        receipts,
        "Mal kabul, Mal kabul yap ile yazılır; yanlışsa iptal edilir."
      )
    ),
    ...record(
      SUPPLIER_RETURN_PAPER as never,
      stepsOnly(
        returns,
        "İade, Tedarikçiye iade et ile yazılır; yanlışsa iptal edilir."
      )
    ),
    ...operationTable(operations, "stock", {
      "stock.receipt.detail": operation({
        input: inPaper,
        run: ({ id }) => movedLines(id, "purchase_dispatch"),
      }),
      "stock.receipt.post": operation({
        input: z.object({
          contact: IN.id,
          order: IN.id.nullable().default(null),
          date: IN.day,
          dispatchNo: dispatchNo.default(""),
          note: IN.note,
          lines: z
            .array(
              z.object({
                product: IN.id,
                quantity: IN.quantity,
                unitPrice: IN.price.nullable().default(null),
                warehouse: IN.id.nullable().default(null),
                /** Blank: the program numbers it. */
                lotNo: z.string().trim().max(60).default(""),
                expiresOn: IN.day.nullable().default(null),
              })
            )
            .min(1, "Gelen ürünleri ekleyin.")
            .max(500),
        }),
        write: true,
        run: (input) => {
          const heads = headsOf(input.lines.map((line) => line.product));
          const found = papers.orderFor(
            input.order,
            "purchase_order",
            input.contact
          );
          const order = found === null ? null : papers.approve(found);
          const lines = papers.chain(
            order,
            input.lines.map((line, index) => {
              const head =
                heads.get(line.product) ??
                refuse("NOT_FOUND", "Ürün bulunamadı.");
              const isDated = head.isLotTracked && head.expiryKind !== "none";
              if (isDated && line.expiresOn === null)
                refuse("INVALID", `${head.name}: lotun tarihini yazın.`, {
                  field: `lines.${String(index)}.expiresOn`,
                });
              return {
                head,
                quantity: line.quantity,
                unitPrice: line.unitPrice,
                warehouse: (line.warehouse ?? homeOf(head)) as WarehouseId,
                lotNo: head.isLotTracked
                  ? line.lotNo || nextCode("lot", "L")
                  : null,
                expiresOn: isDated ? line.expiresOn : null,
                isNew:
                  head.isLotTracked && lots.find(head, line.lotNo) === null,
              };
            })
          );
          const paper = papers.approve(
            papers.draft("purchase_dispatch", {
              contact: input.contact,
              date: input.date,
              reference: input.dispatchNo || null,
              note: input.note || null,
              lines: lines.map(papers.line),
            })
          );
          const source = { type: PAPER_SOURCE, id: paper.id };
          stock.goods.receive({
            source,
            date: input.date,
            lines: lines.map(
              (
                { expiresOn, head, lotNo, quantity, unitPrice, warehouse },
                index
              ) => ({
                variantId: head.variantId,
                warehouseId: warehouse,
                quantity: quantity as Qty4,
                unitCost: (unitPrice ??
                  head.purchasePrice ??
                  0) as number as Price4,
                sourceLineId: paper.lines[index]?.id as string,
                ...(lotNo === null ? {} : { lot: lotNo, expiresOn }),
              })
            ),
          });
          for (const { head, unitPrice } of lines)
            if (unitPrice !== null && unitPrice !== undefined && unitPrice > 0)
              product.variants.setPurchasePrice(
                head.variantId,
                unitPrice as Price4
              );
          const isHeld = settings.read(SETTING.quarantineReceipts) === true;
          const opened = lines.flatMap(({ head, isNew, lotNo }) => {
            if (lotNo === null) return [];
            const { id } = lots.find(head, lotNo) as { id: string };
            if (isHeld && isNew)
              lots.decide({
                lot: id,
                to: "quarantine",
                note: "Mal kabul",
                source,
              });
            return [{ lot: id, lotNo, product: head.productId }];
          });
          return { id: paper.id, number: paper.number, lots: opened };
        },
      }),
      "stock.receipt.cancel": operation({
        input: inPaper.extend({ reason: why }),
        write: true,
        run: ({ id, reason }) => {
          papers.cancel(papers.get(id, "purchase_dispatch"), reason);
          return receipts.get(id);
        },
      }),
      "stock.return.detail": operation({
        input: inPaper,
        run: ({ id }) => movedLines(id, "supplier_return"),
      }),
      "stock.return.post": operation({
        input: z.object({
          contact: IN.id,
          date: IN.day,
          reason: oneOf(RETURN_REASONS),
          note: IN.note,
          dispatchNo: dispatchNo.default(""),
          lines: z
            .array(
              z.object({
                product: IN.id,
                quantity: IN.quantity,
                lot: IN.id.nullable().default(null),
                warehouse: IN.id.nullable().default(null),
              })
            )
            .min(1, "İade edilecek ürünü ekleyin.")
            .max(500),
        }),
        write: true,
        run: (input) => {
          const heads = headsOf(input.lines.map((line) => line.product));
          const lines = input.lines.map((line) => {
            const head =
              heads.get(line.product) ??
              refuse("NOT_FOUND", "Ürün bulunamadı.");
            return {
              ...line,
              head,
              source: null,
              unitPrice: head.purchasePrice,
              lotNo: line.lot === null ? null : lots.require(line.lot).lotNo,
            };
          });
          const said = labelOf(RETURN_REASON_OPTIONS, input.reason);
          const paper = papers.approve(
            papers.draft("supplier_return", {
              contact: input.contact,
              date: input.date,
              note: input.note === "" ? said : `${said}. ${input.note}`,
              lines: lines.map(papers.line),
            })
          );
          const reason = reasonOf(
            "return",
            RETURN_REASON_OPTIONS,
            input.reason
          );
          const { movements, warnings } = goods.leave(
            lines.map((line, index) => ({
              ...line,
              kind: "purchase_return",
              line: paper.lines[index]?.id as string,
              reason,
            }))
          );
          stock.post(
            { type: PAPER_SOURCE, id: paper.id },
            movements.map((each) => ({ ...each, date: input.date }))
          );
          if (input.dispatchNo !== "")
            documents.recordDispatchNumber(paper.id, input.dispatchNo);
          return { id: paper.id, number: paper.number, warnings };
        },
      }),
      "stock.return.setDispatchNo": operation({
        input: inPaper.extend({ dispatchNo }),
        undo: "İrsaliye no",
        run: ({ dispatchNo: number, id }) => {
          papers.get(id, "supplier_return");
          documents.recordDispatchNumber(id, number || null);
          return returns.get(id);
        },
      }),
      "stock.return.cancel": operation({
        input: inPaper.extend({ reason: why }),
        write: true,
        run: ({ id, reason }) => {
          papers.cancel(papers.get(id, "supplier_return"), reason);
          return returns.get(id);
        },
      }),
      "stock.dispose": operation({
        input: z.object({
          product: IN.id,
          lot: IN.id.nullable().default(null),
          warehouse: IN.id.nullable().default(null),
          quantity: IN.quantity,
          reason: oneOf(DISPOSAL_REASONS),
          note: IN.note,
        }),
        write: true,
        run: ({ lot, note, product: id, quantity, reason, warehouse }) => {
          const { movements, warnings } = goods.leave([
            {
              head: headOf(id),
              lot,
              warehouse,
              quantity,
              kind: "scrap",
              reason: reasonOf("scrap", DISPOSAL_REASON_OPTIONS, reason),
              note,
            },
          ]);
          stock.post({ type: DISPOSAL_SOURCE, id: newId() }, movements);
          return { warnings };
        },
      }),

      // --- Sayım --------------------------------------------------------------------------
      "stock.count.sheet": operation({
        input: z.object({ warehouse: IN.id }),
        run: ({ warehouse }) =>
          read.all(
            `SELECT p.id AS product, p.code, p.name, u.symbol AS unit, l.id AS lot, l.lot_no AS lotNo,
                SUM(b.quantity) AS quantity
              FROM stock_balance b JOIN product_variant v ON v.id = b.variant_id
              JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
              LEFT JOIN stock_lot l ON l.id = b.lot_key
              WHERE b.warehouse_id = ? AND p.deleted_at IS NULL
              GROUP BY v.id, b.lot_key HAVING SUM(b.quantity) <> 0 ORDER BY p.name_sort, l.lot_key`,
            warehouse
          ),
      }),
      "stock.count.post": operation({
        input: z.object({
          warehouse: IN.id,
          note: IN.note,
          lines: z
            .array(
              z.object({
                product: IN.id,
                lot: IN.id.nullable().default(null),
                counted: z
                  .number()
                  .int()
                  .min(0, "Sayılan miktar eksi olamaz.")
                  .max(1e13),
              })
            )
            .min(1, "Saydığınız ürünü yazın.")
            .max(5_000),
        }),
        write: true,
        run: ({ lines, note, warehouse }) => {
          const heads = headsOf(lines.map((line) => line.product));
          const place = warehouse as WarehouseId;
          const counted = new Set<string>();
          const movements = lines.flatMap(
            ({ counted: found, lot, product: id }, index) => {
              const head =
                heads.get(id) ?? refuse("NOT_FOUND", "Ürün bulunamadı.");
              const field = `lines.${String(index)}`;
              if (head.isLotTracked && lot === null)
                refuse("INVALID", `${head.name} lot lot sayılır.`, {
                  field: `${field}.lot`,
                });
              const key = `${id}|${lot ?? ""}`;
              if (counted.has(key))
                refuse("INVALID", `${head.name} iki kez yazılmış.`, {
                  field: `${field}.product`,
                });
              counted.add(key);
              const { quantity } = read.one<{ quantity: number }>(
                `SELECT IFNULL(SUM(quantity), 0) AS quantity FROM stock_balance
                  WHERE variant_id = ? AND warehouse_id = ? AND lot_key = ?`,
                head.variantId,
                place,
                lot ?? ""
              ) as { quantity: number };
              const difference = found - quantity;
              if (difference === 0) return [];
              return [
                {
                  variantId: head.variantId,
                  warehouseId: place,
                  lotId: lot as LotId | null,
                  direction: difference > 0 ? (1 as const) : (-1 as const),
                  quantity: Math.abs(difference) as Qty4,
                  kind: difference > 0 ? "count_surplus" : "count_shortage",
                  note,
                },
              ];
            }
          );
          if (movements.length > 0)
            stock.post({ type: COUNT_SOURCE, id: newId() }, movements);
          return { counted: lines.length, changed: movements.length };
        },
      }),

      // --- Lotun durumu ve hareketler -----------------------------------------------------
      "stock.lot.detail": operation({
        input: z.object({ lot: IN.id }),
        run: ({ lot }) => {
          lots.require(lot);
          return {
            places: read.all(
              `SELECT w.id AS warehouse, w.name, SUM(b.quantity) AS quantity FROM stock_balance b
                JOIN stock_warehouse w ON w.id = b.warehouse_id AND w.kind <> 'virtual'
                WHERE b.lot_key = ? GROUP BY w.id HAVING SUM(b.quantity) <> 0 ORDER BY w.name_sort`,
              lot
            ),
            decisions: read.all(
              `SELECT created_at AS at, from_status AS "from", to_status AS "to", note FROM mfg_lot_decision
                WHERE lot_id = ? ORDER BY created_at DESC, id DESC`,
              lot
            ),
          };
        },
      }),
      "stock.lot.setState": operation({
        input: z.object({
          lot: IN.id,
          state: oneOf(LOT_STATES),
          note: IN.note,
        }),
        write: true,
        run: ({ lot: id, note, state }) => {
          const lot = lots.require(id);
          if (state === "blocked" && note === "")
            refuse("INVALID", "Lotun neden bloke edildiğini yazın.", {
              field: "note",
            });
          if (state === "released") lots.mayRelease(lot);
          lots.decide({
            lot: id,
            to: state as (typeof LOT_STATES)[number],
            note,
          });
          return lotView.get(id);
        },
      }),
      "stock.movements": operation({
        input: z.object({
          product: IN.id.nullable().default(null),
          lot: IN.id.nullable().default(null),
          offset: z.number().int().min(0).default(0),
          limit: z.number().int().min(1).max(200).default(50),
        }),
        run: ({ limit, lot, offset, product: id }) => {
          const page = readPage<Record<string, unknown>>(data.db, {
            select: `m.id, m.date, m.occurred_at AS at, m.kind, m.direction * m.quantity AS quantity,
              m.unit_cost AS unitCost, m.reverses_id IS NOT NULL AS isReversal, m.note, p.id AS product, p.name,
              u.symbol AS unit, m.lot_id AS lot, l.lot_no AS lotNo, w.name AS warehouse, r.name AS reason,
              COALESCE(d.number, o.code) AS paper, d.id AS document, d.type AS documentType, o.id AS "order"`,
            from: `stock_movement m JOIN product_variant v ON v.id = m.variant_id
              JOIN product_product p ON p.id = v.product_id JOIN product_unit u ON u.id = p.base_unit_id
              JOIN stock_warehouse w ON w.id = m.warehouse_id LEFT JOIN stock_lot l ON l.id = m.lot_id
              LEFT JOIN stock_reason r ON r.id = m.reason_id
              LEFT JOIN commercialdocument_document d ON d.id = m.source_id
              LEFT JOIN mfg_posting g ON g.id = m.source_id LEFT JOIN mfg_work_order o ON o.id = g.work_order_id`,
            where: allOf([
              ...(id === null
                ? []
                : [
                    { sql: "m.variant_id = ?", params: [headOf(id).variantId] },
                  ]),
              ...(lot === null ? [] : [{ sql: "m.lot_id = ?", params: [lot] }]),
            ]),
            orderBy: "m.created_at DESC, m.id DESC",
            offset,
            limit,
          });
          return {
            ...page,
            rows: page.rows.map((row) => ({
              ...row,
              isReversal: row["isReversal"] === 1,
              kindLabel: labelOf(MOVEMENT_KIND_OPTIONS, row["kind"] as string),
            })),
          };
        },
      }),
    }),
  };
};

export { stockModule };
