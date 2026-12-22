import type { RequestChoice } from "../order-drafts/DeliveryRequest";
import { reorderNotices } from "../order-history/reorder-notices";
import {
  historyOrder,
  historySnapshot,
  orderCounts,
  historyQuery,
  type HistoryFilters,
} from "../order-history/api";
import {
  AuthError,
  type SessionClient,
  type SessionUser,
} from "../authentication/session";
import { addressCollection } from "../delivery-addresses/api";
import { quantity, type Basket, type Draft } from "../order-drafts/api";
import {
  entityId,
  object,
  safeText,
  timestamp,
  RemoteError,
} from "../../shared/remote";
export type Company = {
  id: string;
  legalName: string;
  tradeName: string;
  status: "ACTIVE";
  erpCustomerReference: string | null;
};
export type Contact = {
  id: string;
  companyId: string;
  displayName: string;
  role: "CUSTOMER_ADMIN" | "CUSTOMER_USER";
  status: string;
};
export type Product = {
  availableQuantity?: string | null;
  id: string;
  sku: string;
  name: string;
  sellingUom: string;
  minimumOrderQuantity: string;
  price: { amount: string; currency: string } | null;
};
export type SalesOrder = {
  id: string;
  companyId: string;
  orderNumber: string | null;
  createdAt: string;
  status: string;
  integrationStatus: string;
};
export type Confirmation = {
  id: string;
  orderId: string;
  customerUserId: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED";
  createdAt: string;
  decidedAt?: string;
  reason?: string | null;
};
export type Note = {
  id: string;
  companyId: string;
  orderId: string;
  authorUserId: string;
  note: string;
  createdAt: string;
};
export type Directory<T> = {
  counts?: Record<string, number>;
  items: T[];
  total: number;
  offset: number;
  limit: number;
};
const bad = (): never => {
  throw new RemoteError("unavailable");
};
export function salesId(v: string) {
  if (!entityId(v)) throw new RemoteError("invalid");
  return v.toLowerCase();
}
function company(v: unknown): Company {
  if (
    !object(v) ||
    !entityId(v.id) ||
    !safeText(v.legalName, 200) ||
    !safeText(v.tradeName, 200, true) ||
    v.status !== "ACTIVE" ||
    !(v.erpCustomerReference === null || safeText(v.erpCustomerReference, 200))
  )
    return bad();
  return {
    id: v.id,
    legalName: v.legalName,
    tradeName: v.tradeName,
    status: "ACTIVE",
    erpCustomerReference: v.erpCustomerReference,
  };
}
function contact(v: unknown, cid: string): Contact {
  if (
    !object(v) ||
    !entityId(v.id) ||
    v.companyId !== cid ||
    !safeText(v.displayName, 160) ||
    !["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(v.role as string) ||
    !["ACTIVE", "SUSPENDED", "DEACTIVATED"].includes(v.status as string)
  )
    return bad();
  return {
    id: v.id,
    companyId: cid,
    displayName: v.displayName,
    role: v.role as Contact["role"],
    status: v.status as string,
  };
}
function product(v: unknown): Product {
  if (
    !object(v) ||
    !entityId(v.id) ||
    !safeText(v.sku, 100) ||
    !safeText(v.name, 300) ||
    !safeText(v.sellingUom, 64) ||
    typeof v.minimumOrderQuantity !== "string" ||
    !quantity(v.minimumOrderQuantity) ||
    !(
      v.price === null ||
      (object(v.price) &&
        typeof v.price.amount === "string" &&
        /^(0|[1-9]\d{0,11})(\.\d{1,6})?$/.test(v.price.amount) &&
        typeof v.price.currency === "string" &&
        /^[A-Z]{3}$/.test(v.price.currency))
    )
  )
    return bad();
  return {
    id: v.id,
    sku: v.sku,
    name: v.name,
    sellingUom: v.sellingUom,
    minimumOrderQuantity: v.minimumOrderQuantity,
    price: v.price as Product["price"],
    ...(v.availableQuantity === null ||
    (typeof v.availableQuantity === "string" &&
      /^\d+(\.\d+)?$/.test(v.availableQuantity))
      ? { availableQuantity: v.availableQuantity }
      : {}),
  };
}
export function salesOrder(v: unknown, cid: string): SalesOrder {
  if (
    !object(v) ||
    !entityId(v.id) ||
    v.companyId !== cid ||
    !(v.orderNumber === null || safeText(v.orderNumber, 100)) ||
    !timestamp(v.createdAt) ||
    ![
      "DRAFT",
      "PENDING_CUSTOMER_CONFIRMATION",
      "SUBMITTED",
      "CONFIRMED",
      "FULFILLING",
      "DELIVERED",
      "CANCELLED",
      "REJECTED",
    ].includes(v.status as string) ||
    ![
      "NOT_SENT",
      "PENDING",
      "PROCESSING",
      "SUCCESS",
      "FAILED",
      "RETRYING",
    ].includes(v.integrationStatus as string)
  )
    return bad();
  return {
    id: v.id,
    companyId: cid,
    orderNumber: v.orderNumber as string | null,
    createdAt: v.createdAt as string,
    status: v.status as string,
    integrationStatus: v.integrationStatus as string,
  };
}
export function salesBasket(
  v: unknown,
  cid: string,
  uid: string,
  expected?: string,
): Basket {
  if (
    !object(v) ||
    !object(v.draft) ||
    !Array.isArray(v.items) ||
    v.items.length > 100
  )
    return bad();
  const d = v.draft;
  if (
    !entityId(d.id) ||
    (expected && d.id !== expected) ||
    d.companyId !== cid ||
    d.createdByUserId !== uid ||
    d.status !== "DRAFT" ||
    d.integrationStatus !== "NOT_SENT" ||
    typeof d.version !== "string" ||
    !/^draft-[a-f0-9]{64}$/.test(d.version) ||
    !timestamp(d.createdAt) ||
    !timestamp(d.updatedAt) ||
    !(d.deliveryAddressId === null || entityId(d.deliveryAddressId))
  )
    return bad();
  const items = v.items.map((i) => {
    if (
      !object(i) ||
      !entityId(i.id) ||
      !entityId(i.productId) ||
      typeof i.quantity !== "string" ||
      !quantity(i.quantity)
    )
      return bad();
    return { id: i.id, productId: i.productId, quantity: i.quantity };
  });
  if (
    new Set(items.map((i) => i.id)).size !== items.length ||
    new Set(items.map((i) => i.productId)).size !== items.length
  )
    return bad();
  return {
    draft: {
      id: d.id,
      companyId: cid,
      createdByUserId: uid,
      createdAt: d.createdAt as string,
      updatedAt: d.updatedAt as string,
      version: d.version,
      deliveryAddressId: d.deliveryAddressId as string | null,
    },
    items,
  };
}
export function salesConfirmation(
  v: unknown,
  orderId: string,
): Confirmation | null {
  if (v === null) return null;
  if (
    !object(v) ||
    !entityId(v.id) ||
    v.orderId !== orderId ||
    !entityId(v.customerUserId) ||
    !["PENDING", "CONFIRMED", "REJECTED"].includes(v.status as string) ||
    !timestamp(v.createdAt) ||
    (v.status !== "PENDING" &&
      (!timestamp(v.decidedAt) ||
        (v.status === "CONFIRMED"
          ? v.reason !== null
          : !safeText(v.reason, 1000))))
  )
    return bad();
  return {
    id: v.id,
    orderId,
    customerUserId: v.customerUserId,
    status: v.status as Confirmation["status"],
    createdAt: v.createdAt as string,
    ...(v.status === "PENDING"
      ? {}
      : {
          decidedAt: v.decidedAt as string,
          reason: v.reason as string | null,
        }),
  };
}
export class SalesClient {
  constructor(
    private session: SessionClient,
    private user: SessionUser,
    readonly adminDraft = false,
  ) {}
  private async call(
    path: string,
    signal: AbortSignal,
    method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
    body?: unknown,
    key?: string,
  ): Promise<Record<string, unknown>> {
    if (
      this.user.role !== (this.adminDraft ? "INTERNAL_ADMIN" : "SALES_STAFF") ||
      this.user.companyId !== null ||
      this.user.mustChangePassword
    )
      throw new RemoteError("forbidden");
    try {
      const r = await this.session.request(path, {
        method,
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        ...(key ? { idempotencyKey: key } : {}),
      });
      if (!r.ok)
        throw new RemoteError(
          r.status === 400 || r.status === 413 || r.status === 415
            ? "invalid"
            : r.status === 401
              ? "session"
              : r.status === 403
                ? "forbidden"
                : r.status === 404
                  ? "not-found"
                  : r.status === 409
                    ? "conflict"
                    : r.status === 429
                      ? "rate"
                      : "unavailable",
        );
      if (
        !/^application\/json(?:;|$)/i.test(r.headers.get("content-type") ?? "")
      )
        return bad();
      const v: unknown = await r.json();
      if (
        !object(v) ||
        v.success !== true ||
        !entityId(v.requestId) ||
        !object(v.data)
      )
        return bad();
      return v.data;
    } catch (e) {
      if (e instanceof RemoteError) throw e;
      if (e instanceof AuthError)
        throw new RemoteError(
          ["session", "restricted"].includes(e.code)
            ? "session"
            : "unavailable",
        );
      throw new RemoteError("unavailable");
    }
  }
  get cartOwner() {
    return this.user;
  }
  async transfer(
    cid: string,
    id: string,
    signal: AbortSignal,
    confirmation?: { version: string; reason: string; confirmed: true },
  ) {
    if (!this.adminDraft) throw new RemoteError("forbidden");
    const result = await this.call(
      this.draftBase(cid) + "/order-drafts/" + salesId(id) + "/takeover",
      signal,
      confirmation ? "POST" : "GET",
      confirmation,
    );
    if (
      !entityId(result.owner) ||
      typeof result.version !== "string" ||
      !/^draft-[a-f0-9]{64}$/.test(result.version) ||
      (confirmation && result.owner !== this.user.id)
    )
      return bad();
    return { owner: result.owner, version: result.version };
  }
  private draftBase(cid: string) {
    return this.adminDraft
      ? "/api/v1/admin/companies/" + salesId(cid)
      : this.base(cid);
  }
  private catalogueBase(cid: string) {
    return this.adminDraft
      ? "/api/v1/companies/" + salesId(cid)
      : this.base(cid);
  }
  private base(cid: string) {
    if (this.adminDraft) throw new RemoteError("forbidden");
    return `/api/v1/sales/companies/${salesId(cid)}`;
  }
  private async page<T extends { id: string }>(
    path: string,
    offset: number,
    signal: AbortSignal,
    parse: (v: unknown) => T,
    echo = true,
    query?: string,
    limit = 20,
  ): Promise<Directory<T>> {
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000)
      throw new RemoteError("invalid");
    const v = await this.call(
      path + "?" + (query ?? `offset=${offset}&limit=20`),
      signal,
    );
    if (
      !Array.isArray(v.items) ||
      v.items.length > limit ||
      !Number.isSafeInteger(v.total) ||
      (v.total as number) < 0 ||
      (v.items.length && offset + v.items.length > (v.total as number)) ||
      (echo && (v.offset !== offset || v.limit !== limit))
    )
      return bad();
    const items = v.items.map(parse);
    if (new Set(items.map((i) => i.id)).size !== items.length) return bad();
    return {
      items,
      total: v.total as number,
      offset,
      limit,
      ...(path === "/api/v1/sales/orders"
        ? { counts: orderCounts(v.counts) }
        : {}),
    };
  }
  companies(offset: number, s: AbortSignal) {
    return this.page("/api/v1/sales/companies", offset, s, company);
  }
  async company(cid: string, s: AbortSignal) {
    const v = company((await this.call(this.catalogueBase(cid), s)).company);
    if (v.id !== cid) return bad();
    return v;
  }
  contacts(cid: string, offset: number, s: AbortSignal) {
    return this.page(
      `${this.catalogueBase(cid)}/users`,
      offset,
      s,
      (v) => contact(v, cid),
      !this.adminDraft,
    );
  }
  catalog(cid: string, offset: number, s: AbortSignal) {
    return this.page(
      `${this.catalogueBase(cid)}/catalog`,
      offset,
      s,
      product,
      !this.adminDraft,
    );
  }
  async product(cid: string, id: string, s: AbortSignal) {
    const r = product(
      (await this.call(`${this.catalogueBase(cid)}/catalog/${salesId(id)}`, s))
        .product,
    );
    if (r.id !== id) return bad();
    return r;
  }
  assignedOrders(
    offset: number,
    s: AbortSignal,
    filters?: HistoryFilters,
    companyId?: string,
    limit = 20,
  ) {
    const query = new URLSearchParams(
      filters
        ? historyQuery(
            {
              ...filters,
              status: filters.status === "DRAFT" ? "all" : filters.status,
            },
            offset,
            limit,
          )
        : { offset: String(offset), limit: String(limit) },
    );
    if (filters?.status === "DRAFT") query.set("status", "DRAFT");
    if (companyId) query.set("companyId", salesId(companyId));
    return this.page(
      "/api/v1/sales/orders",
      offset,
      s,
      (v) => {
        if (
          !object(v) ||
          !entityId(v.companyId) ||
          !safeText(v.companyName, 240)
        )
          return bad();
        if (companyId && v.companyId !== companyId) return bad();
        return { ...salesOrder(v, v.companyId), companyName: v.companyName };
      },
      true,
      query.toString(),
      limit,
    );
  }
  orders(cid: string, offset: number, s: AbortSignal) {
    return this.page(`${this.base(cid)}/orders`, offset, s, (v) =>
      salesOrder(v, cid),
    );
  }
  async evidence(cid: string, id: string, s: AbortSignal) {
    const data = await this.call(
      this.base(cid) + "/orders/" + salesId(id) + "/submission-evidence",
      s,
    );
    const order = historyOrder(data.order, cid);
    if (!object(data.order) || order.id !== id) return bad();
    return {
      order: { ...order, snapshot: historySnapshot(data.order.snapshot) },
    };
  }
  async order(cid: string, id: string, s: AbortSignal) {
    const r = salesOrder(
      (await this.call(`${this.base(cid)}/orders/${salesId(id)}`, s)).order,
      cid,
    );
    if (r.id !== id) return bad();
    return r;
  }
  async addresses(cid: string, s: AbortSignal) {
    const r = addressCollection(
      await this.call(
        `/api/v1/companies/${salesId(cid)}/delivery-addresses`,
        s,
      ),
    );
    if (r.companyId !== cid) return bad();
    return r.items.filter((a) => a.active);
  }
  async create(
    cid: string,
    address: string,
    s: AbortSignal,
    origin: { source: string; poReference?: string; internalRemarks?: string },
  ) {
    const v = await this.call(
      `${this.draftBase(cid)}/order-drafts`,
      s,
      "POST",
      {
        ...origin,
        deliveryAddressId: salesId(address),
      },
    );
    const basket = salesBasket(
      { draft: v.draft, items: [] },
      cid,
      this.user.id,
    );
    return basket;
  }
  async basket(cid: string, id: string, s: AbortSignal) {
    return salesBasket(
      await this.call(
        `${this.draftBase(cid)}/order-drafts/${salesId(id)}/items`,
        s,
      ),
      cid,
      this.user.id,
      id,
    );
  }
  async reorder(cid: string, id: string, source: string, s: AbortSignal) {
    const data = await this.call(
      this.draftBase(cid) + "/order-drafts/" + salesId(id) + "/reorder",
      s,
      "POST",
      { source },
    );
    const { draft } = salesBasket(data, cid, this.user.id);
    return { id: draft.id, notices: reorderNotices(data) };
  }
  async deleteEmpty(cid: string, draft: Draft, s: AbortSignal) {
    if (!this.adminDraft) throw new RemoteError("forbidden");
    const r = await this.call(
      this.draftBase(cid) + "/order-drafts/" + salesId(draft.id),
      s,
      "DELETE",
      { version: draft.version },
    );
    if (r.deleted !== true || r.draftId !== draft.id) return bad();
  }
  async draftState(
    cid: string,
    id: string,
    s: AbortSignal,
  ): Promise<{ basket: Basket | null; closed: SalesOrder | null }> {
    const companyId = salesId(cid),
      orderId = salesId(id);
    try {
      return { basket: await this.basket(companyId, orderId, s), closed: null };
    } catch (e) {
      if (
        !(e instanceof RemoteError) ||
        !["not-found", "conflict"].includes(e.code)
      )
        throw e;
      if (this.adminDraft) throw e;
      return { basket: null, closed: await this.order(companyId, orderId, s) };
    }
  }
  async address(cid: string, draft: Draft, address: string, s: AbortSignal) {
    const v = await this.call(
      `${this.draftBase(cid)}/order-drafts/${salesId(draft.id)}`,
      s,
      "PATCH",
      { version: draft.version, deliveryAddressId: salesId(address) },
    );
    return salesBasket(
      { draft: v.draft, items: [] },
      cid,
      this.user.id,
      draft.id,
    ).draft;
  }
  async item(
    cid: string,
    draft: Draft,
    change:
      | { kind: "add"; productId: string; quantity: string }
      | { kind: "update"; id: string; quantity: string }
      | { kind: "remove"; id: string },
    s: AbortSignal,
  ) {
    if (change.kind !== "remove" && !quantity(change.quantity))
      throw new RemoteError("invalid");
    const v = await this.call(
      `${this.draftBase(cid)}/order-drafts/${salesId(draft.id)}/items${change.kind === "add" ? "" : `/${salesId(change.id)}`}`,
      s,
      change.kind === "add"
        ? "POST"
        : change.kind === "update"
          ? "PATCH"
          : "DELETE",
      {
        version: draft.version,
        ...(change.kind === "add"
          ? { productId: salesId(change.productId), quantity: change.quantity }
          : change.kind === "update"
            ? { quantity: change.quantity }
            : {}),
      },
    );
    return salesBasket(v, cid, this.user.id, draft.id);
  }
  checkout(cid: string) {
    if (!this.adminDraft) throw new RemoteError("forbidden");
    const base = this.draftBase(cid) + "/order-drafts/";
    return {
      review: ({ draft }: Basket, deliveryRequest?: RequestChoice) =>
        this.call(
          base + salesId(draft.id) + "/checkout",
          new AbortController().signal,
          "POST",
          {
            version: draft.version,
            ...(deliveryRequest ? { deliveryRequest } : {}),
          },
        ),
      place: async (
        { draft }: Basket,
        quoteToken: string,
        deliveryRequest?: RequestChoice,
      ) => {
        const receipt = await this.call(
          base + salesId(draft.id) + "/submit",
          new AbortController().signal,
          "POST",
          {
            version: draft.version,
            quoteToken,
            confirmed: true,
            ...(deliveryRequest ? { deliveryRequest } : {}),
          },
          "checkout:" + quoteToken,
        );
        if (receipt.orderId !== draft.id) throw new RemoteError("unavailable");
      },
    };
  }
  async confirmation(cid: string, id: string, s: AbortSignal) {
    return salesConfirmation(
      (
        await this.call(
          `${this.draftBase(cid)}/orders/${salesId(id)}/confirmation`,
          s,
        )
      ).confirmation,
      id,
    );
  }
  async revise(
    cid: string,
    id: string,
    confirmationId: string,
    s: AbortSignal,
  ) {
    const data = await this.call(
      this.draftBase(cid) + "/orders/" + salesId(id) + "/confirmation/revise",
      s,
      "POST",
      { confirmationId: salesId(confirmationId) },
      "revision:" + confirmationId,
    );
    if (!entityId(data.draftId) || data.draftId === id) return bad();
    return data.draftId;
  }
  async requestConfirmation(
    cid: string,
    draft: Draft,
    contactId: string,
    s: AbortSignal,
    key: string,
  ) {
    const r = salesConfirmation(
      (
        await this.call(
          `${this.draftBase(cid)}/orders/${salesId(draft.id)}/confirmation`,
          s,
          "POST",
          { version: draft.version, customerUserId: salesId(contactId) },
          key,
        )
      ).confirmation,
      draft.id,
    );
    if (!r || r.customerUserId !== contactId || r.status !== "PENDING")
      return bad();
    return r;
  }
  private notesPath(cid: string, id: string) {
    return `/api/v1/companies/${salesId(cid)}/orders/${salesId(id)}/internal-notes`;
  }
  private note(v: unknown, cid: string, id: string): Note {
    if (
      !object(v) ||
      !entityId(v.id) ||
      v.companyId !== cid ||
      v.orderId !== id ||
      !entityId(v.authorUserId) ||
      typeof v.note !== "string" ||
      !v.note.trim() ||
      [...v.note].length > 4000 ||
      v.note.includes("\0") ||
      !timestamp(v.createdAt)
    )
      return bad();
    return {
      id: v.id,
      companyId: cid,
      orderId: id,
      authorUserId: v.authorUserId,
      note: v.note,
      createdAt: v.createdAt as string,
    };
  }
  notes(cid: string, id: string, offset: number, s: AbortSignal) {
    return this.page(
      this.notesPath(cid, id),
      offset,
      s,
      (v) => this.note(v, cid, id),
      false,
    );
  }
  async addNote(cid: string, id: string, note: string, s: AbortSignal) {
    if (!note.trim() || [...note].length > 4000 || note.includes("\0"))
      throw new RemoteError("invalid");
    return this.note(
      (await this.call(this.notesPath(cid, id), s, "POST", { note })).note,
      cid,
      id,
    );
  }
}
