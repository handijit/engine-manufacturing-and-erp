import { uniqueKey } from "@handijitcom/data";
import { createSequences, createStore } from "@handijitcom/data/sqlite";
import type { DataContext, Sequences, Store } from "@handijitcom/data/sqlite";
import type { Outputs } from "@handijitcom/doc-template/sqlite";
import {
  createDocTemplateStore,
  createOutputs,
} from "@handijitcom/doc-template/sqlite";
import { createAssetService } from "@handijitcom/domain-asset/sqlite";
import { createAttachmentStore } from "@handijitcom/domain-attachment/sqlite";
import { createCommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import type { CommercialDocumentService } from "@handijitcom/domain-commercial-document/sqlite";
import { createEmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { EmployeeService } from "@handijitcom/domain-employee/sqlite";
import type { ManufacturingService } from "@handijitcom/domain-manufacturing";
import { createManufacturingService } from "@handijitcom/domain-manufacturing/sqlite";
import type { AccountId, Contact, ContactId } from "@handijitcom/domain-party";
import { contactRecordService } from "@handijitcom/domain-party/sqlite";
import type {
  ContactRecordService,
  PartyStore,
} from "@handijitcom/domain-party/sqlite";
import { companyVatRate, VAT_RATE_SETTING } from "@handijitcom/app-kit";
import type { Pct2 } from "@handijitcom/decimal";
import type {
  GroupId,
  ProductEvent,
  ProductId,
  VariantId,
} from "@handijitcom/domain-product";
import { createProductService } from "@handijitcom/domain-product/sqlite";
import type { ProductService } from "@handijitcom/domain-product/sqlite";
import { createFollowupService } from "@handijitcom/domain-reminder/sqlite";
import type { WarehouseId } from "@handijitcom/domain-stock";
import {
  createStockService,
  stockItem,
} from "@handijitcom/domain-stock/sqlite";
import type { StockItem, StockService } from "@handijitcom/domain-stock/sqlite";
import type { MfgProgramDefinition } from "@handijitcom/engine-manufacturing-and-erp";
import {
  CONTACT_KINDS,
  SETTING_DEFAULTS,
} from "@handijitcom/engine-manufacturing-and-erp";
import type {
  ProductType,
  WarehouseRole,
} from "@handijitcom/engine-manufacturing-and-erp";
import { serviceRecordOps } from "@handijitcom/engine-kit";
import type {
  RecordDefinition,
  RecordService,
  SearchHit,
} from "@handijitcom/engine-kit";
import {
  companyLetterhead,
  createCompanyClock,
  createSettingStore,
} from "@handijitcom/engine-kit/sqlite";
import type {
  CompanyClock,
  EngineWorld,
  OperationTable,
  OperationWorld,
  SearchSource,
  SettingStore,
} from "@handijitcom/engine-kit/sqlite";

import { DOCUMENT_RULES } from "./document-rules";
import { PRODUCTION_KINDS } from "./goods";
import { createReader, refuse } from "./kit";
import type { Reader } from "./kit";
import { SUPPLIER_RETURN } from "./papers";
import { createParty } from "./party";
import { createPlaces } from "./places";
import { MFG_TABLE, SETTING_TABLE } from "./schema";
import type { MfgTableName } from "./schema";

/** A stored row as a module reads it. */
type StoredRow = Readonly<Record<string, unknown>> & {
  readonly id: string;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly deleted_at: string | null;
};

/** What a world is made with. */
type WorldOptions = {
  readonly program: MfgProgramDefinition;
  /** The documents' stylesheet (`readDocumentCss()`). */
  readonly stylesheet: string;
};

/** The one variant a card has, with what its rows on screen and on paper say. */
type ProductHead = {
  readonly productId: string;
  readonly variantId: VariantId;
  readonly code: string;
  readonly name: string;
  readonly type: ProductType;
  readonly unit: string;
  /** The decimals its quantity is written with: 0 for a piece, 3 for a kilogram. */
  readonly decimals: number;
  readonly isLotTracked: boolean;
  readonly expiryKind: "none" | "use_by" | "best_before";
  /** What a line of it takes now: its card's VAT rate, else the company's. */
  readonly vatRate: number;
  /** Why it has no VAT (GİB's code); null with VAT, and where the card does not say. */
  readonly exemptionCode: string | null;
  /** `Price4`, without VAT. */
  readonly purchasePrice: number | null;
  readonly salePrice: number | null;
  /** The warehouse its card names; null for its type's. */
  readonly warehouse: WarehouseId | null;
};

/** What the modules tell each other. */
type Registry = {
  /** Told of every write of a card (`domain-product`'s events), before and after it. */
  readonly productListeners: ((event: ProductEvent) => void)[];
  /** What Ctrl+K finds. */
  readonly sources: SearchSource[];
  /** The record services other records name (a reference in an export and an import). */
  readonly services: Map<string, RecordService>;
};

/** One open file's services (`createWorld`). */
type MfgWorld = EngineWorld & {
  readonly program: MfgProgramDefinition;
  readonly data: DataContext;
  readonly operations: OperationWorld;
  readonly clock: CompanyClock;
  readonly settings: SettingStore;
  readonly outputs: Outputs;
  /** The documents' stylesheet, for the labels drawn without a template. */
  readonly stylesheet: string;
  readonly read: Reader;
  readonly registry: Registry;
  readonly sequences: Sequences;
  /** The cards and their accounts; this program posts no money to them. */
  readonly party: PartyStore;
  readonly contacts: ContactRecordService;
  readonly employee: EmployeeService;
  readonly product: ProductService;
  readonly stock: StockService;
  readonly item: StockItem;
  readonly documents: CommercialDocumentService;
  readonly recipes: ManufacturingService["recipes"];
  readonly asset: ReturnType<typeof createAssetService>;
  /** The store of one of the engine's own tables. */
  readonly store: <R extends StoredRow = StoredRow>(
    table: MfgTableName
  ) => Store<R>;
  /** The nine operations of a record a service keeps. */
  readonly record: (
    definition: RecordDefinition<never>,
    service: RecordService
  ) => OperationTable;
  /** The warehouse the program uses for this, made at the first start. */
  readonly place: (role: WarehouseRole) => WarehouseId;
  /** The product group a type is kept as. */
  readonly typeGroup: (type: ProductType) => string;
  /** The warehouse a product is kept in: its card's, else its type's. */
  readonly homeOf: (head: ProductHead) => WarehouseId;
  /** The card of a product; a missing one is refused. */
  readonly headOf: (product: string) => ProductHead;
  /** The cards of products already picked, read at once. */
  readonly headsOf: (
    products: readonly string[]
  ) => ReadonlyMap<string, ProductHead>;
  /** A firm's account, opened when it has none yet: papers name accounts. */
  readonly accountOf: (contact: string) => AccountId;
  /** The firm an account belongs to. */
  readonly holderOf: (account: string) => Contact;
  /** The next number of a series (`UE-0042`). */
  readonly nextCode: (series: string, prefix: string) => string;
};

const HEAD_SQL = `SELECT p.id AS productId, v.id AS variantId, p.code AS code, p.name AS name,
    g.code AS type, u.symbol AS unit, u.decimals AS decimals, p.tracking = 'lot' AS isLotTracked,
    p.expiry_kind AS expiryKind, p.group_id AS groupId, p.vat_rate AS ownVat, p.exemption_code AS exemptionCode, v.purchase_price AS purchasePrice,
    v.sale_price AS salePrice, w.id AS warehouse
  FROM product_product p JOIN product_variant v ON v.product_id = p.id AND v.deleted_at IS NULL
  JOIN product_unit u ON u.id = p.base_unit_id JOIN product_group g ON g.id = p.group_id
  LEFT JOIN stock_warehouse w ON w.id = json_extract(p.custom_json, '$.warehouse') AND w.deleted_at IS NULL
  WHERE p.id IN (SELECT value FROM json_each(?))`;

const CONTACT_KIND_SPECS = Object.fromEntries(
  CONTACT_KINDS.map((kind) => [
    kind.value,
    { kind: kind.side, ...("role" in kind ? { roles: [kind.role] } : {}) },
  ])
);

/**
 * One open file's services, made once and handed to every module: engine-kit's world, the
 * company's clock, the settings, the outputs and the domain services the modules share.
 */
const createWorld = (
  engine: EngineWorld,
  { program, stylesheet }: WorldOptions
): MfgWorld => {
  const { context, serviceImports, undo } = engine;
  const { data, transaction } = context;
  const operations: OperationWorld = {
    isModuleOn: program.isModuleOn,
    track: undo.track,
    transaction,
  };
  const clock = createCompanyClock(data);
  const read = createReader(context.db);
  const settings = createSettingStore(data, {
    table: SETTING_TABLE,
    defaults: { ...SETTING_DEFAULTS, [VAT_RATE_SETTING]: program.vatRate },
  });
  const registry: Registry = {
    productListeners: [],
    sources: [],
    services: new Map(),
  };
  // A movement's moment is a business fact: it is the company's day, a sample's past one too.
  const facts = { ...data, now: clock.now };

  const party = createParty(data, context.events, () => ({
    subjects: [
      asset,
      stock,
      product,
      employee,
      createAttachmentStore(data),
      createFollowupService({ context: data, triggers: [] }),
    ],
    accounts: [documents],
  }));
  const contacts = contactRecordService(party, {
    context: data,
    today: clock.today,
    keyedBy: "contact",
    kinds: CONTACT_KIND_SPECS,
    // Who works here has a card too, and is nobody's customer.
    extension: {
      from: "JOIN party_contact w ON w.id = c.id AND w.kind <> 'employee'",
    },
  });
  const stock = createStockService(facts, {
    // A count or a late receipt puts it right; the stock report names what is below zero.
    negativeStock: () => "allow",
    movementKinds: PRODUCTION_KINDS,
  });
  const product = createProductService(data, {
    companyRate: () => companyVatRate(settings) as Pct2 | null,
    onEvent: (event) => {
      stock.onProductEvent(event);
      for (const listener of registry.productListeners) listener(event);
    },
  });
  const employee = createEmployeeService(data, { contacts: party.contacts });
  const asset = createAssetService(data);
  const holderOf = (account: string): Contact => {
    const owner = party.accounts.get(account as AccountId);
    // A file of an older version may name a firm that is gone.
    return owner === null
      ? refuse("NOT_FOUND", "Firma bulunamadı; silinmiş olabilir.")
      : (party.contacts.get(owner.contactId) as Contact);
  };
  const documents = createCommercialDocumentService(data, {
    types: [SUPPLIER_RETURN],
    ledger: party.ledger,
    partyOf: (account) => {
      const card = holderOf(account);
      return { ...card, phone: card.phoneE164 };
    },
  });
  const { recipes } = createManufacturingService(data, {
    isRecipeUsed: (recipe) =>
      read.one(
        `SELECT 1 FROM mfg_work_order WHERE bom_revision_id = ? AND status <> 'draft'
          AND deleted_at IS NULL LIMIT 1`,
        recipe
      ) !== undefined,
  });
  const { place, typeGroup } = createPlaces({ product, read, settings, stock });

  const headsOf: MfgWorld["headsOf"] = (products) =>
    new Map(
      read
        .all<
          Omit<ProductHead, "isLotTracked" | "vatRate"> & {
            readonly isLotTracked: number;
            readonly groupId: string;
            readonly ownVat: number | null;
          }
        >(HEAD_SQL, JSON.stringify(products))
        .map(({ groupId, ownVat, ...row }) => {
          const { exemptionCode, rate } = product.vat.resolve(
            {
              id: row.productId as ProductId,
              groupId: groupId as GroupId,
              vatRate: ownVat as Pct2 | null,
              exemptionCode: row.exemptionCode,
            },
            "sale"
          );
          return [
            row.productId,
            {
              ...row,
              vatRate: rate,
              exemptionCode,
              isLotTracked: row.isLotTracked === 1,
            },
          ];
        })
    );
  /** What a reference names: a sheet writes a product by its code as often as by its name. */
  const referenceOf = (name: string) => {
    const service = registry.services.get(name);
    return service === undefined || name !== "product"
      ? service
      : {
          get: service.get,
          list: service.list,
          find: (_field: string, value: string) => {
            const byCode = read.one<{ id: string }>(
              "SELECT id FROM product_product WHERE code_key = ? AND deleted_at IS NULL",
              uniqueKey(value)
            );
            return byCode === undefined ? undefined : [byCode.id];
          },
        };
  };
  const outputs = createOutputs({
    data,
    store: createDocTemplateStore(data),
    company: () => companyLetterhead(data),
    stylesheet,
  });
  return {
    ...engine,
    program,
    data,
    operations,
    clock,
    settings,
    stylesheet,
    read,
    registry,
    sequences: createSequences(data),
    party,
    contacts,
    employee,
    product,
    stock,
    // The critical level is kept once per product, at the raw materials' warehouse.
    item: stockItem(facts, product, stock, {
      warehouse: () => place("raw"),
    }),
    documents,
    recipes,
    asset,
    outputs: {
      ...outputs,
      register: (provider) =>
        outputs.register({
          ...provider,
          choices: DOCUMENT_RULES[provider.code] ?? {},
        }),
    },
    store: <R extends StoredRow = StoredRow>(table: MfgTableName) =>
      createStore<R>(data, MFG_TABLE[table]),
    record: (definition, service) => {
      registry.services.set(definition.id, service);
      return serviceRecordOps(definition, service, {
        track: undo.track,
        transaction,
        batches: serviceImports,
        isModuleOn: program.isModuleOn,
        text: program.text,
        refs: referenceOf,
      });
    },
    place,
    typeGroup,
    homeOf: ({ type, warehouse }) =>
      warehouse ?? place(type === "consumable" ? "raw" : type),
    headOf: (id) =>
      headsOf([id]).get(id) ?? refuse("NOT_FOUND", "Ürün bulunamadı."),
    headsOf,
    accountOf: (contact) =>
      contacts.get(contact) === null
        ? refuse("NOT_FOUND", "Firma bulunamadı.")
        : party.accounts.ensure(contact as ContactId).id,
    holderOf,
    nextCode: (series, prefix) =>
      createSequences(data).next(`mfg.${series}`, {
        prefix: `${prefix}-`,
        width: 4,
      }).text,
  };
};

/** A row's title and code for the search. */
const hit = (
  kind: string,
  id: string,
  title: string,
  subtitle: string
): SearchHit => ({ kind, id, title, subtitle });

export type { MfgWorld, ProductHead, Registry, StoredRow, WorldOptions };
export { createWorld, hit };
