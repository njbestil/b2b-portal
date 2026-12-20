import { adminOrderGroups } from "@b2b-portal/contracts";
import { orderSources } from "./order-origin.js";
import { catalogFold } from "./catalog-filters.js";
import type {
  AdminOrderRepository,
  AdminOrderRecord,
} from "../repositories/admin-orders.js";
import type { OrderSummary } from "../repositories/orders.js";
import type { PageRequest } from "../repositories/common.js";
import { requirePermission, type AuthorizedActor } from "./authorization.js";
import { AccountStatusError, statusId } from "./account-status.js";
import { checkedAdminPage } from "./admin-companies.js";
import {
  checkedHistoryFilters,
  historyStatuses,
} from "./order-history-filters.js";
import { historyView } from "./tenant-queries.js";
import { draftQuantity } from "./draft-quantities.js";
export class AdminOrderError extends Error {
  constructor(readonly code: "invalid_input" | "not_found" | "unavailable") {
    super("Order inspection could not be confirmed.");
  }
}
export function adminOrderFilters(v: unknown) {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new AdminOrderError("invalid_input");
  const { source, creator, ...raw } = v as Record<string, unknown>;
  if (
    (source !== undefined && !orderSources.some((s) => s === source)) ||
    (creator !== undefined && !text(creator, 160))
  )
    throw new AdminOrderError("invalid_input");
  const group =
    raw.status === "OPEN" || raw.status === "COMPLETED"
      ? adminOrderGroups[raw.status]
      : undefined;
  try {
    return {
      ...(typeof source === "string" ? { source } : {}),
      ...(typeof creator === "string"
        ? { creator: catalogFold(creator.trim()) }
        : {}),
      ...checkedHistoryFilters({
        ...raw,
        ...(group || raw.status === "DRAFT" ? { status: "all" } : {}),
      }),
      ...(raw.status === "DRAFT" ? { status: "DRAFT" as const } : {}),
      ...(group ? { statuses: group } : {}),
    };
  } catch {
    throw new AdminOrderError("invalid_input");
  }
}
const text = (v: unknown, max: number): v is string =>
  typeof v === "string" &&
  !!v.trim() &&
  v.length <= max &&
  !Array.from(v).some((c) => {
    const n = c.codePointAt(0)!;
    return n < 32 || (n >= 127 && n <= 159) || (n >= 0xd800 && n <= 0xdfff);
  });
export function adminOrderSummary(r: OrderSummary) {
  if (
    !r ||
    !["DRAFT", ...historyStatuses].includes(r.status) ||
    ![
      "NOT_SENT",
      "PENDING",
      "PROCESSING",
      "SUCCESS",
      "FAILED",
      "RETRYING",
    ].includes(r.integrationStatus) ||
    !(r.orderNumber === null || text(r.orderNumber, 256)) ||
    typeof r.createdAt !== "string" ||
    !Number.isFinite(Date.parse(r.createdAt))
  )
    throw new AdminOrderError("unavailable");
  return {
    id: statusId(r.id),
    companyId: statusId(r.companyId),
    createdByUserId: statusId(r.createdByUserId),
    orderNumber: r.orderNumber,
    createdAt: new Date(r.createdAt).toISOString(),
    status: r.status,
    integrationStatus: r.integrationStatus,
  };
}
export function adminOrderDetail(
  r: AdminOrderRecord,
  companyId: string,
  id: string,
) {
  const summary = adminOrderSummary(r);
  if (summary.companyId !== companyId || summary.id !== id)
    throw new AdminOrderError("unavailable");
  const creator = r.creator;
  if (
    creator &&
    (creator.id !== r.createdByUserId ||
      !text(creator.displayName, 160) ||
      ![
        "CUSTOMER_ADMIN",
        "CUSTOMER_USER",
        "SALES_STAFF",
        "INTERNAL_ADMIN",
      ].includes(creator.role))
  )
    throw new AdminOrderError("unavailable");
  // Reuse the existing checked immutable-history projection and retained approver rule.
  const snapshot = historyView(r).snapshot;
  if (snapshot && ["DRAFT", "PENDING_CUSTOMER_CONFIRMATION"].includes(r.status))
    throw new AdminOrderError("unavailable");
  let current = null;
  if (
    r.current &&
    !snapshot &&
    ["DRAFT", "PENDING_CUSTOMER_CONFIRMATION"].includes(r.status)
  ) {
    if (!Array.isArray(r.current.items) || r.current.items.length > 100)
      throw new AdminOrderError("unavailable");
    const items = r.current.items.map((i) => ({
      id: statusId(i.id),
      productId: statusId(i.productId),
      quantity: draftQuantity(i.quantity),
    }));
    if (
      new Set(items.map((i) => i.id)).size !== items.length ||
      new Set(items.map((i) => i.productId)).size !== items.length
    )
      throw new AdminOrderError("unavailable");
    const d = r.current.delivery,
      deliveryAddressId =
        r.current.deliveryAddressId === null
          ? null
          : statusId(r.current.deliveryAddressId);
    if (
      d &&
      (statusId(d.id) !== deliveryAddressId ||
        !text(d.label, 160) ||
        !text(d.address, 500))
    )
      throw new AdminOrderError("unavailable");
    current = {
      items,
      deliveryAddressId,
      delivery: d ? { id: d.id, label: d.label, address: d.address } : null,
    };
  }
  return {
    ...summary,
    creator: creator
      ? { id: creator.id, displayName: creator.displayName, role: creator.role }
      : null,
    snapshot,
    current,
  };
}
export const allAdminCompanies = Symbol("all admin companies");
export function createAdminOrders(repository: AdminOrderRepository) {
  const identity = (a: AuthorizedActor) => {
    requirePermission(a, "accounts.status.read");
    if (a.role !== "INTERNAL_ADMIN" || a.companyId !== null)
      throw new AccountStatusError("forbidden");
    return {
      userId: statusId(a.userId),
      sessionId: statusId(a.sessionId),
      accessExpiresAt: a.accessExpiresAt,
    };
  };
  return {
    async list(
      a: AuthorizedActor,
      company: unknown,
      input?: PageRequest,
      raw: unknown = {},
    ) {
      const actor = identity(a),
        companyId = company === allAdminCompanies ? null : statusId(company),
        page = checkedAdminPage(input),
        filters = adminOrderFilters(raw);
      const result = await repository.list(actor, companyId, page, filters);
      if (
        !Number.isSafeInteger(result.total) ||
        result.total < 0 ||
        result.items.length > page.limit ||
        result.total < result.items.length ||
        (result.items.length &&
          page.offset + result.items.length > result.total)
      )
        throw new AdminOrderError("unavailable");
      const items = result.items.map((r) => ({
        ...adminOrderSummary(r),
        customer: r.customer,
        creatorName: r.creatorName,
        source: r.source,
        amount: r.amount,
        currency: r.currency,
      }));
      if (
        new Set(items.map((i) => i.id)).size !== items.length ||
        (companyId !== null && items.some((i) => i.companyId !== companyId))
      )
        throw new AdminOrderError("unavailable");
      return { items, total: result.total, counts: result.counts, ...page };
    },
    async detail(a: AuthorizedActor, company: unknown, key: unknown) {
      const actor = identity(a),
        companyId = statusId(company),
        id = statusId(key),
        r = await repository.detail(actor, companyId, id);
      if (!r) throw new AdminOrderError("not_found");
      try {
        return adminOrderDetail(r, companyId, id);
      } catch {
        throw new AdminOrderError("unavailable");
      }
    },
  };
}
export type AdminOrders = ReturnType<typeof createAdminOrders>;
