export interface DraftActor {
  readonly userId: string;
  readonly sessionId: string;
  readonly companyId: string;
  readonly role:
    "CUSTOMER_ADMIN" | "CUSTOMER_USER" | "SALES_STAFF" | "INTERNAL_ADMIN";
  readonly accessExpiresAt: string;
}
export interface OrderDraft {
  readonly id: string;
  readonly companyId: string;
  readonly createdByUserId: string;
  readonly orderNumber: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly status: "DRAFT";
  readonly integrationStatus: "NOT_SENT";
  readonly deliveryAddressId: string | null;
  readonly version: string;
}
export interface DraftItem {
  readonly id: string;
  readonly productId: string;
  readonly quantity: string;
}
export interface DraftItems {
  readonly draft: OrderDraft;
  readonly items: readonly DraftItem[];
}
export interface DraftCommercialTerm {
  readonly itemId: string;
  readonly productId: string;
  readonly quantity: string;
  readonly amount: string;
  readonly currency: string;
}
/** Private, server-derived provider references; never returned to the client. */
export interface DraftValidationContext {
  readonly draft: OrderDraft;
  readonly customerReference: string | null;
  readonly addressEligible: boolean;
  readonly commercialBaseline: readonly DraftCommercialTerm[] | null;
  readonly lines: readonly (DraftItem & {
    readonly productReference: string | null;
  })[];
}
export type DraftItemChange =
  | {
      readonly kind: "add";
      readonly productId: string;
      readonly quantity: string;
    }
  | {
      readonly kind: "update";
      readonly itemId: string;
      readonly quantity: string;
    }
  | { readonly kind: "remove"; readonly itemId: string };
/** Creator-owned draft port for customers and currently assigned Sales.
 * No confirmation, submission or ERP mutation capability. */
export type Transfer = {
  previous: string;
  owner: string;
  reason: string;
  at: string;
  version: string;
};
export interface OrderDraftRepository {
  withAttachment<T>(
    actor: DraftActor,
    id: string,
    write: boolean,
    work: () => Promise<T>,
  ): Promise<T>;
  takeover(
    actor: DraftActor,
    id: string,
    change?: { version: string; reason: string },
  ): Promise<{ owner: string; version: string; previous?: string }>;

  reorder(
    actor: DraftActor,
    id: string,
    catalog: import("./catalog-sync.js").CatalogSnapshot,
    origin: ReturnType<
      typeof import("../services/order-origin.js").parseOrderOrigin
    >,
  ): Promise<
    DraftItems & {
      issues: readonly { readonly code: string; readonly itemId?: string }[];
      prices: readonly {
        itemId: string;
        previous: string;
        current: string | null;
        currency: string | null;
        changed: boolean;
      }[];
    }
  >;
  acknowledgeTerms(
    actor: DraftActor,
    id: string,
    version: string,
    terms: readonly DraftCommercialTerm[],
  ): Promise<OrderDraft>;
  validationContext(
    actor: DraftActor,
    id: string,
    version: string,
  ): Promise<DraftValidationContext>;
  items(actor: DraftActor, id: string): Promise<DraftItems>;
  changeItem(
    actor: DraftActor,
    id: string,
    version: string,
    change: DraftItemChange,
  ): Promise<DraftItems>;
  create(
    actor: DraftActor,
    deliveryAddressId: string | null,
    origin: ReturnType<
      typeof import("../services/order-origin.js").parseOrderOrigin
    >,
  ): Promise<OrderDraft>;
  find(actor: DraftActor, id: string): Promise<OrderDraft | null>;
  update(
    actor: DraftActor,
    id: string,
    version: string,
    deliveryAddressId: string | null,
  ): Promise<OrderDraft>;
  remove(actor: DraftActor, id: string, version: string): Promise<void>;
}
