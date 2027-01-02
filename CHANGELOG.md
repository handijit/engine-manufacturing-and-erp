# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [1.1.0] - 2027-01-02

### Added

- `qa-screens.json`: what the engine's window tested in full, for its programs to leave out.
- `dashboard.bar` gives the bottom bar its figures: open, late and short orders, each as many as the list it opens has.
- "Reçeteyi düzelt" puts the recipe in force right in one step; the one before stays as it was (`bom.bom.correct`).
- Good pieces, scrap and the end of an operation are written in one form (`shopfloor.record`).
- "Yeni müşteri", "Yeni tedarikçi", "Yeni ürün" and "Yeni çalışan" stand in the form that asks for one.
- A past due date, more than planned, more than ordered and more than in stock are asked about, not refused.

- "Mamul gir" of an order without operations takes what was spoilt ("Fire") and, if known, why: its material leaves the
  stock, the order closes once good and spoilt are the plan, and "Fire nedenleri ve oranı" has it as "Mamul girişi". All
  of it may be spoilt. `mfg_posting.scrap_qty` and `scrap_reason_id` (schema step 3).

- `orders.order.discount` and `purchasing.order.discount`: a discount of the whole order, an amount or a rate. The totals
  say subtotal, "İskonto (%10)" and total; an approved order's does not change, and says why.
- A firm's page starts its order, its purchase order and its goods receipt with the firm filled in.

### Changed

- A paper closed, cancelled or opened again and an entry taken back do without their reason: the record says "Neden
  yazılmadı". A recall and a decision of quality taken back still ask for it.
- A record's summary leaves out what was never written instead of a row of "–"; the facts are app-kit's own list.
- "Fire nedenleri ve oranı" reads the movements of its period's entries alone, not those of every entry there ever was.
- Every screen stays open in its own tab, as it was left: its search, its filters and what is typed. Under every screen
  stands a bar of figures (open, late and short orders), each opening the list it is of.
- The open tab of a searched or filtered list counts what is under it, as the bar's figure and the foot of the list do.
- The summary of every record is read without scrolling: up to six values beside each other. "Öncelik" is said only of an
  order that has one ("Öncelikli (3, en çok 9)"), and phones are written as they are dialled.
- "Giderildi" of a fault stands beside what happened, whole in a small window.
- A deleted record's tab goes back to its list. A half typed line of a table is asked about from any tab.
- A button of a notice ("Geri al", "Kaydı aç") opens its page also when the tab it came from is closed.
- The discount of an approved order changes too, a customer's or a supplier's, until it is cancelled or closed; its number
  stays and its next paper says the new amount.
- Needs app-kit 8.40.0, ui 4.36.3, domain-commercial-document 2.32 and React 19.2.
- The lists tell the work without the record being opened: whose, which goods, the amount, the discount, what is left and
  the state first, then days, numbers and telephones; so do the tables on the records' pages. New fields: `work`,
  `contact_phone`, `discount`, `discount_rate` of the papers, `contact_name` and `left_qty` of a work order, `last_work`,
  `last_on` and `open_orders` of a firm, `amount` of an outsourced job, `contact_name` of a box.
- The first column of a list opens the row's own record, also where it names the customer.
- Purchase orders and outsourced jobs open with all of them; the state is a filter to choose.
- `total` of a paper without prices is null, not 0,00.
- "Üretim emri maliyeti" and "Ürün standart maliyeti" write a worked out unit cost with two decimals ("885,18 TL" of 885,1830), on
  the screen and on paper. The value, its sorting, the sums and the number in Excel and CSV keep every digit.
- A paper leaves out a box nothing is written in; the föy and the picking list name the customer.
- "Günlük çalışma (dakika)" of a station is asked no more; nothing read it. What was written stays in the file.
- A saved PDF is named after the product, the firm or the machine, the paper and its number.
- "Emri aç" instead of "Emri aç ve başlat". "Onayla" of a customer's order is a button on its page.
- A new product is asked for less; the rest is on its page. A product with another's name is told.
- Requires @handijitcom/electron ^2.10.0, @handijitcom/report ^1.11.0.
- Requires @handijitcom/app-kit ^8.40.0, @handijitcom/engine-kit ^2.33.0 and @handijitcom/ui ^4.36.3. `react-dom` is a peer dependency: the form of a new
  record opens over the one that asks for it.
- Requires @handijitcom/domain-commercial-document ^2.32.0, @handijitcom/domain-party ^1.28.2,
  @handijitcom/domain-employee ^1.11.0 and @handijitcom/domain-stock ^2.9.0.

### Fixed

- A row opens its record from what it begins with in every list; a corrective action opened only from its "No", at the end
  of a wide row.
- "Arızalar" names who reported a fault; the column said the code the program keeps.
- The tabs of "Stok" stay in their place and keep their counts when another is chosen.
- A list says the filters that are on once, over its rows.
- A date typed while a suggested one arrives keeps its digits (ui 4.36.3).
- The tour "Siparişten üretime geçin" ends on a waiting order's button, wherever "Üretim emirleri" was left.
- "Termini gelen" opens the orders it counts, the late ones with those that come within a week.
- An open line of a recipe, an order or a plan was lost when the record's next step was pressed: it is kept first, or
  the step waits until it is right.
- Taking back an output takes back the materials it used by itself with it, and one of those the output they were
  written with.
- A count that is not saved asks before it is left, also when another warehouse is chosen.
- The warning of a stock below zero is said once per product, with what was there and what went out.

## [1.0.3] - 2026-12-27

### Fixed

- "Geri al" of a file asks of each record what "Sil" asks: a firm named in an order, an outsourced operation or a
  nonconformity and an employee named in a production record stay, with the reason. They were removed.
- A product and a station can be removed once the draft, the recipe or the order that named them is removed.
- A line of an order, a recipe or a plan that is not added or taken away says why, also when the record changed
  meanwhile; so does a code read at a shipment, a count or a box. They said "İşlem yapılamadı. Yeniden deneyin."
- Giving goods back to a supplier who is gone, in a file of an older version, is refused in words.

## [1.0.2] - 2026-12-26

### Fixed

- A button that writes or prints by the press alone says it is at work until the answer and takes no second press: the
  next step and the actions of a record's page, the row buttons of operations, recipes, boxes, staff and lines, "Sayımı
  kaydet", "Yeni koli" and the ⋯ actions of the lists (`@handijitcom/app-kit` 8.25).
- The reports by the day answer sooner over a long period: the day of an instant is worked out once a day, not once a
  row (`@handijitcom/report` 1.8.3).
- The page of a cancelled order opens again, a customer's and a supplier's: it said "Belge zaten iptal edilmiş." and
  showed nothing. Its lines say that nothing was sent or came and nothing is waited for.
- A form writes nothing before what it shows is read, and nothing of the one chosen before: the count of another
  warehouse, a receipt and a shipment of another order, "Malzeme çek" and every form with a table of rows. A read that
  fails is said with "Yeniden dene" (`reads` of `@handijitcom/app-kit` 8.27).

## [1.0.1] - 2026-12-26

### Added

- `MFG_SCHEMA_V2_SQL`, the second migration step: `mfg_reopening` keeps what an order cost at a closing that a later
  day took back. A file of 1.0.0 takes it when it is opened.

### Fixed

- A past day's report no longer changes when something of it is taken back later: it stays on its own day and comes off
  on the day it was taken back. So do the goods and scrap made, the stops, the reasons for scrap, the staff's goods and
  minutes, the materials an order took, an order's cost, count differences and disposals, and services. What is taken
  back the day it was written is in no report, as before.
- "Bugün üretilen" agrees with Günlük üretim: goods of an earlier day taken back today come off it.

## [1.0.0] - 2026-12-25

First release: the whole Üretim program for a workshop that makes to order and to stock.

### Added

- Customer orders, their work orders and shipments; how much of an order is made and sent.
- Products with revisions of their recipe and operations. A work order is opened and started in one step; what is
  short is a warning, not a refusal. Receiving its product takes the materials without lots by the recipe
  (`mfg_posting.output_id`), a material with lots is issued by reading them, and the order closes itself when its
  plan is full; taking the receipt back gives the materials back and opens it again. Operations are written from
  the stations or with barcode cards.
- A shipment and a receipt of goods are one screen each. What is typed in a list is changed in its cell, new lines
  are written in the table, and every record a cell names is a link to it.
- Lots from the supplier's to the customer's: receipts, quarantine, boxes and pallets, the family tree
  both ways, recalls, counts, returns and disposal; a lot past its use-by date is neither used nor sent.
- Quality: control plans, readings, nonconformities and corrective actions. Machines and moulds with their
  service and breakdowns. Purchasing and work done outside.
- What a product should cost and what an order did; the reports, the papers and the labels. The orders' progress, the
  corrective actions and the work done outside always show today.
- Üretim emri maliyeti stays quick with hundreds of open orders, Sevk's list with thousands of shipments made for
  orders, and the search box with 45,000 lots and 25,000 work orders.
- Ayarlar › Belge seçenekleri: the logo, the phone, a note, and the signature boxes, prices' VAT and pictures
  where no rule wants them. A paper is kept as it was issued; a look at it keeps nothing.
- "Bugün", the tours and the help, moving data in and out, a workshop's sample and its removal, "Geri al".
- No line asks for its VAT: a product takes its card's rate, else Ayarlar › Firma's; an order's draft shows it at its
  end, where it is changed. An approved order keeps what it was written with.
- A firm written twice becomes one, and "Birleştirmeyi geri al" makes them two again until something new is written for
  the one that stayed. A control names the receipt, the order or the nonconformity it was opened for as a link.
- Ctrl+N opens what a list's button opens, a fault, a shipment or a goods receipt too.
- Requires @handijitcom/engine-kit ^2.27.0, @handijitcom/app-kit ^8.23.1, @handijitcom/ui ^4.25.0,
  @handijitcom/data ^2.19.0, @handijitcom/domain-product ^4.0.0, @handijitcom/domain-stock ^2.8.0,
  @handijitcom/domain-party ^1.23.4, @handijitcom/domain-attachment ^2.0.0, @handijitcom/domain-commercial-document ^2.25.0,
  @handijitcom/electron ^2.7.0, @handijitcom/print ^1.6.0, @handijitcom/document-theme ^1.8.1,
  @handijitcom/doc-template ^1.8.0 and @handijitcom/report ^1.8.0.
