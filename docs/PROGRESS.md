# Progress of engine-manufacturing-and-erp

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-manufacturing-and-erp-doc.md`, the screens `ux/manufacturing-and-erp.md`.

## Done

- The 24 tables, the migration chain and what a merge of two cards moves.
- The records of firms, products, work centres, recipes, warehouses, reasons and employees; a
  recipe's new revision, its putting in force and the explosion of a quantity.

- Production: work orders, release and availability, issue and output, the stations' ledger and the
  workshop's cards, costs, orders and shipments, receipts, returns, disposal, counts, purchasing,
  subcontracting, boxes and pallets, the family tree and the recall (3.4/1-8, 14, 16).
- Quality (plans, controls, nonconformities, corrective actions) and equipment (machines, moulds,
  service, breakdowns), Bugün's list of what waits, Geri al, random worlds (3.4/9-13, 15; S14-S19).
- The 19 reports, the 12 papers, the labels of lots and packages.
- The workshop's sample, what goes with it and what stays; the reasons a new file has.

- The screens, the tours and the help; G1-G12 within their clicks, the cards of a burst, a page left
  while it writes, the read-only program.

## Next

1. qa's gates in the heavy lane, volume (S13), the program `uretim`.

## Decisions

- What waits is read from the lists' own queries (`dashboard.today`); no job keeps tasks for it.
- A completed control is final; a nonconformity's decision is taken back with `withdraw`, a service
  with `equipment.maintenance.cancel`: both move ledgers, so they are not in Geri al.
- Deciding on part of a nonconformity leaves the rest as an open one of its own.
- An equipment's counter is its opening plus its wear; a reading is posted only when it moves.
- That a station is faulty is asked with `equipment.station.status`; release and queue never refuse.
- What an order took and made is a posting (`mfg_posting`) its stock movements name as their source;
  the family tree is read from it, no table links lots.
- A step that writes a ledger (stock, a document's events, an operation's log) is not in Geri al: it
  has a step of its own that takes it back.
- A draft order, a customer's or a supplier's, is removed, not cancelled; approving it, its first
  work order, shipment or receipt makes it final, and then only its termin changes.
- An order's work orders are made for what is left, less what is being made and what is usable.
- What is to be bought counts quarantined goods and goods on the way as there; a product with a recipe
  is made, never bought.
- Goods return to a supplier with a paper of their own (`supplier_return`), and are destroyed with
  `stock.dispose`; each has its own reasons.
- A firm gets no more of an operation than waits for it; what it brings back stands in the
  operation's log. A station's rate and whether it is a firm's are read when an order is released.
- The blocking of a recall is not in Geri al: each lot is freed on its own page.
- A box is closed before it ships; a best-before date is answered for when it ships.
- A report that no single query answers (needs, order costs, service plans) is computed first and
  handed to its query as JSON.
- A new file has nine reasons of its own (`FIRST_REASONS`); one removed does not come back.
- A service written on a sample machine goes with the machine; a breakdown keeps it.
- Labels are channels, not outputs: many records, each with its copies, in one print.
- Series: SIP, SAS, SVK, MKB, IAD; UE, L, KL, GC, FS.

- A draft order points at the recipe in force; its release copies the one in force on that day.
- A lot with a control still to do is not released by hand.
- An order whose product keeps no lots keeps its lot links up to the order; the family tree says so.
- "Gelen lot karantinaya düşer" is a rule of Ürünler ve reçeteler › Kurallar, not of Ayarlar.
- A lot past its "son tüketim tarihi" is neither drawn nor shipped: it is scrapped or returned to its
  supplier, each a reason of its own. Past its "tavsiye edilen tüketim tarihi" it is, with a reason.
- Which day a lot carries is asked on the product's card; "Tarihi yok" is an answer too, none is
  taken for granted.
- The four warehouses are known by their ids (`stock.warehouses`): their user may rename them.
- The critical level is of the whole stock and is kept at the raw materials' warehouse.
- The product's own warehouse is in its card's `custom_json`; without one its type's is used.
- A draft order does not freeze its recipe; every later state does.
- "Geri al" in a message names its write (`core.undo` with `step`): after another change it is refused.
- Whoever leaves a page while it writes is not pulled back: `useSteps` asks before it opens a page.
- Two cards are merged only within one side: a customer never becomes a supplier.
- Ayarlar has no Cihazlar: a reader needs no setting, a label's printer is chosen as it prints.
- The dispatch prints as "Sevk fişi" and names the irsaliye's number (domain-commercial-document 2.18).
