# Changelog

All notable changes to this package are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the package follows
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [1.0.0] - 2026-12-23

First release: the whole Üretim program for a workshop that makes to order and to stock.

### Added

- Customer orders, their work orders and shipments; how much of an order is made and sent.
- Products with revisions of their recipe and operations; work orders released, stopped and closed, their
  materials issued by lot, their operations written from the stations or with barcode cards.
- Lots from the supplier's to the customer's: receipts, quarantine, boxes and pallets, the family tree
  both ways, recalls, counts, returns and disposal; a lot past its use-by date is neither used nor sent.
- Quality: control plans, readings, nonconformities and corrective actions. Machines and moulds with their
  service and breakdowns. Purchasing and work done outside.
- What a product should cost and what an order did; the reports, the papers and the labels.
- Ayarlar › Belge seçenekleri: the logo, the phone, a note, and the signature boxes, prices' VAT and pictures
  where no rule wants them. A paper is kept as it was issued; a look at it keeps nothing.
- "Bugün", the tours and the help, moving data in and out, a workshop's sample and its removal, "Geri al".
- Requires @handijitcom/engine-kit ^2.25.0, @handijitcom/app-kit ^8.18.2, @handijitcom/ui ^4.23.1,
  @handijitcom/electron ^2.7.0, @handijitcom/print ^1.6.0, @handijitcom/document-theme ^1.8.1,
  @handijitcom/doc-template ^1.7.0, @handijitcom/data ^2.18.0, @handijitcom/report ^1.8.0,
  @handijitcom/domain-commercial-document ^2.24.1 and @handijitcom/domain-party ^1.16.1.
