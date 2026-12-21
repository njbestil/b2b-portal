import { adminOrderGroups } from "@b2b-portal/contracts";
import {
  AuthError,
  type SessionClient,
  type SessionUser,
} from "../authentication/session";
import {
  createApiTransport,
  entityId,
  object,
  RemoteError,
  safeText,
  timestamp,
  type ApiTransport,
} from "../../shared/remote";
import {
  historyQuery,
  historySnapshot,
  historyStatuses,
  type HistoryFilters,
  type HistorySnapshot,
} from "../order-history/api";
import { integrationStatuses } from "../admin-operations/api";
export const adminOrderStatuses = ["DRAFT", ...historyStatuses];
export type AdminOrder = {
  id: string;
  companyId: string;
  createdByUserId: string;
  orderNumber: string | null;
  createdAt: string;
  status: string;
  integrationStatus: string;
};
export type AdminDetail = AdminOrder & {
  creator: { id: string; displayName: string; role: string } | null;
  snapshot: HistorySnapshot | null;
  current: {
    items: { id: string; productId: string; quantity: string }[];
    deliveryAddressId: string | null;
    delivery: { id: string; label: string; address: string } | null;
  } | null;
};
export function adminOrder(v: unknown, company: string): AdminOrder {
  if (
    !object(v) ||
    !entityId(v.id) ||
    v.companyId !== company ||
    !entityId(v.createdByUserId) ||
    !timestamp(v.createdAt) ||
    !(v.orderNumber === null || safeText(v.orderNumber, 256)) ||
    !adminOrderStatuses.includes(v.status as string) ||
    !integrationStatuses.includes(
      v.integrationStatus as (typeof integrationStatuses)[number],
    )
  )
    throw new RemoteError("unavailable");
  return {
    id: v.id,
    companyId: company,
    createdByUserId: v.createdByUserId,
    createdAt: v.createdAt,
    orderNumber: v.orderNumber,
    status: v.status as string,
    integrationStatus: v.integrationStatus as string,
  };
}
export function adminDetail(
  v: unknown,
  company: string,
  id: string,
): AdminDetail {
  const base = adminOrder(v, company);
  if (base.id !== id || !object(v)) throw new RemoteError("unavailable");
  const c = v.creator;
  if (
    c !== null &&
    (!object(c) ||
      c.id !== base.createdByUserId ||
      !safeText(c.displayName, 160) ||
      ![
        "INTERNAL_ADMIN",
        "SALES_STAFF",
        "CUSTOMER_ADMIN",
        "CUSTOMER_USER",
      ].includes(c.role as string))
  )
    throw new RemoteError("unavailable");
  const snapshot = historySnapshot(v.snapshot);
  if (
    snapshot &&
    ["DRAFT", "PENDING_CUSTOMER_CONFIRMATION"].includes(base.status)
  )
    throw new RemoteError("unavailable");
  let current = null;
  if (v.current !== null) {
    if (
      snapshot ||
      !["DRAFT", "PENDING_CUSTOMER_CONFIRMATION"].includes(base.status) ||
      !object(v.current) ||
      !Array.isArray(v.current.items) ||
      v.current.items.length > 100 ||
      !(
        v.current.deliveryAddressId === null ||
        entityId(v.current.deliveryAddressId)
      )
    )
      throw new RemoteError("unavailable");
    const items = v.current.items.map((i) => {
      if (
        !object(i) ||
        !entityId(i.id) ||
        !entityId(i.productId) ||
        typeof i.quantity !== "string" ||
        i.quantity.length > 64 ||
        !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(i.quantity) ||
        !/[1-9]/.test(i.quantity)
      )
        throw new RemoteError("unavailable");
      return { id: i.id, productId: i.productId, quantity: i.quantity };
    });
    if (
      new Set(items.map((i) => i.id)).size !== items.length ||
      new Set(items.map((i) => i.productId)).size !== items.length
    )
      throw new RemoteError("unavailable");
    const d = v.current.delivery;
    if (
      d !== null &&
      (!object(d) ||
        d.id !== v.current.deliveryAddressId ||
        !safeText(d.label, 160) ||
        !safeText(d.address, 500))
    )
      throw new RemoteError("unavailable");
    current = {
      items,
      deliveryAddressId: v.current.deliveryAddressId,
      delivery: d
        ? {
            id: d.id as string,
            label: d.label as string,
            address: d.address as string,
          }
        : null,
    };
  }
  return {
    ...base,
    creator: c
      ? {
          id: c.id as string,
          displayName: c.displayName as string,
          role: c.role as string,
        }
      : null,
    snapshot,
    current,
  };
}
export function adminOrdersLink(company: string, id: string) {
  if (!entityId(company) || !entityId(id)) throw new RemoteError("invalid");
  return "/orders?" + new URLSearchParams({ companyId: company, orderId: id });
}
export function adminOrderSelection(q: URLSearchParams) {
  if (
    [...q.keys()].some((k) => !["companyId", "orderId"].includes(k)) ||
    q.getAll("companyId").length > 1 ||
    q.getAll("orderId").length > 1
  )
    throw new RemoteError("invalid");
  const company = q.get("companyId") ?? "",
    order = q.get("orderId") ?? "";
  if (
    (company && !entityId(company)) ||
    (order && (!company || !entityId(order)))
  )
    throw new RemoteError("invalid");
  return { company: company.toLowerCase(), order: order.toLowerCase() };
}
export class AdminOrdersClient {
  private transport: ApiTransport;
  constructor(
    session: SessionClient,
    private user: SessionUser,
    transport?: ApiTransport,
  ) {
    this.transport =
      transport ??
      createApiTransport(async (p, i) => {
        try {
          return await session.request(p, i);
        } catch (e) {
          if (
            e instanceof AuthError &&
            ["session", "restricted"].includes(e.code)
          )
            throw new RemoteError("session");
          throw e;
        }
      });
  }
  private read(company: string, suffix: string, s: AbortSignal) {
    if (
      this.user.role !== "INTERNAL_ADMIN" ||
      this.user.companyId !== null ||
      this.user.mustChangePassword
    )
      throw new RemoteError("forbidden");
    if (
      (!company && !suffix.startsWith("?")) ||
      (company && !entityId(company))
    )
      throw new RemoteError("invalid");
    return this.transport(
      {
        path: company
          ? `/api/v1/admin/companies/${company}/orders${suffix}`
          : "/api/v1/admin/orders" + suffix,
        method: "GET",
      },
      s,
    );
  }
  async list(
    company: string,
    filters: HistoryFilters & { source?: string; creator?: string },
    offset: number,
    s: AbortSignal,
    limit = 20,
  ) {
    const special =
      filters.status === "DRAFT" ||
      Object.hasOwn(adminOrderGroups, filters.status);
    const q = historyQuery(
        {
          search: filters.search,
          status: filters.status,
          from: filters.from,
          to: filters.to,
          ...(special ? { status: "all" } : {}),
        },
        offset,
        limit,
      ),
      params = new URLSearchParams(q);
    if (special) params.set("status", filters.status);
    if (filters.creator?.trim()) params.set("creator", filters.creator.trim());
    if (filters.source) params.set("source", filters.source);
    const v = await this.read(company, "?" + params, s);
    if (
      !object(v) ||
      !Array.isArray(v.items) ||
      v.items.length > limit ||
      v.offset !== offset ||
      v.limit !== limit ||
      !Number.isSafeInteger(v.total) ||
      (v.total as number) < 0 ||
      v.items.length > (v.total as number) ||
      (v.items.length && offset + v.items.length > (v.total as number))
    )
      throw new RemoteError("unavailable");
    const items = v.items.map((i) => {
      if (!object(i) || !entityId(i.companyId))
        throw new RemoteError("unavailable");
      const label = (value: unknown) =>
        safeText(value, 256) ? (value as string) : null;
      return {
        ...adminOrder(i, company || i.companyId),
        customer: label(i.customer),
        creatorName: label(i.creatorName),
        source: label(i.source),
        amount: label(i.amount),
        currency: label(i.currency),
      };
    });
    const counts: Record<string, number> = {};
    if (object(v.counts))
      for (const status of adminOrderStatuses) {
        const value = v.counts[status] ?? 0;
        if (
          typeof value !== "number" ||
          !Number.isSafeInteger(value) ||
          value < 0
        )
          throw new RemoteError("unavailable");
        counts[status] = value;
      }
    if (new Set(items.map((i) => i.id)).size !== items.length)
      throw new RemoteError("unavailable");
    return { items, counts, total: v.total as number, offset };
  }
  async detail(company: string, id: string, s: AbortSignal) {
    if (!entityId(id)) throw new RemoteError("invalid");
    const v = await this.read(company, "/" + id, s);
    if (!object(v)) throw new RemoteError("unavailable");
    return adminDetail(v.order, company, id);
  }
}
