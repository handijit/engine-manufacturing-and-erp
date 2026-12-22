# Progress of engine-manufacturing-and-erp

Deleted when the engine is ready for its first release. The contract is program-docs
`engines/engine-manufacturing-and-erp-doc.md`, the screens `ux/manufacturing-and-erp.md`.

## Done

- The 24 tables, the migration chain and what a merge of two cards moves.
- The records of firms, products, work centres, recipes, warehouses, reasons and employees; a
  recipe's new revision, its putting in force and the explosion of a quantity.

## Next

1. Production: work orders, release and availability, issue with lot links, shop floor events and
   totals, output, orders and shipments, receipts, purchasing, costs, subcontracting, family tree,
   recall (engine document 3.4/1-8, 14, 16; S01-S13).
2. Quality and equipment (3.4/9-13, 15; S16-S19), the daily jobs, random worlds (S14).
3. Outputs, reports, the sample.
4. Screens, tours, G1-G12, qa, volume.

## Decisions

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
- The dispatch prints as "Sevk fişi" and names the irsaliye's number (domain-commercial-document 2.18).
