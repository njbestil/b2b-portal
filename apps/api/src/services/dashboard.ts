import type {
  DashboardRepository,
  DashboardOrder,
  DashboardCounts,
} from "../repositories/dashboard.js";
import { requirePermission, type AuthorizedActor } from "./authorization.js";
import { statusId } from "./account-status.js";
import { historyStatuses } from "./order-history-filters.js";
export class DashboardError extends Error {
  constructor(readonly code: "invalid_input" | "unavailable" = "unavailable") {
    super("Dashboard is temporarily unavailable.");
  }
}
export const openDashboardStatuses = [
  "PENDING_CUSTOMER_CONFIRMATION",
  "SUBMITTED",
  "CONFIRMED",
  "FULFILLING",
];
export const dashboardExceptionStatuses = ["FAILED", "RETRYING"];
export function dashboardOrder(row: DashboardOrder) {
  if (
    !row ||
    typeof row.companyName !== "string" ||
    !row.companyName.trim() ||
    row.companyName.length > 256 ||
    !(
      row.orderNumber === null ||
      (typeof row.orderNumber === "string" &&
        !!row.orderNumber.trim() &&
        row.orderNumber.length <= 256)
    ) ||
    !historyStatuses.includes(row.status as (typeof historyStatuses)[number]) ||
    ![
      "NOT_SENT",
      "PENDING",
      "PROCESSING",
      "SUCCESS",
      "FAILED",
      "RETRYING",
    ].includes(row.integrationStatus) ||
    typeof row.createdAt !== "string" ||
    !Number.isFinite(Date.parse(row.createdAt))
  )
    throw new DashboardError();
  for (const t of [row.companyName, row.orderNumber ?? ""])
    if (
      Array.from(t).some((c) => {
        const n = c.codePointAt(0)!;
        return n < 32 || (n >= 127 && n <= 159) || (n >= 0xd800 && n <= 0xdfff);
      })
    )
      throw new DashboardError();
  return {
    id: statusId(row.id),
    companyId: statusId(row.companyId),
    companyName: row.companyName,
    orderNumber: row.orderNumber,
    createdAt: new Date(row.createdAt).toISOString(),
    status: row.status,
    integrationStatus: row.integrationStatus,
  };
}
export function createDashboard(repository: DashboardRepository) {
  return async (a: AuthorizedActor) => {
    requirePermission(a, "profile.read");
    const customer = ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(a.role),
      companyId = customer ? statusId(a.companyId) : null;
    if (!customer && a.companyId !== null) throw new DashboardError();
    const r = await repository.read({
      userId: statusId(a.userId),
      sessionId: statusId(a.sessionId),
      role: a.role,
      companyId,
      accessExpiresAt: a.accessExpiresAt,
    });
    try {
      if (
        !r ||
        typeof r.observedAt !== "string" ||
        !Number.isFinite(Date.parse(r.observedAt)) ||
        !r.counts ||
        Object.values(r.counts).some((n) => !Number.isSafeInteger(n) || n < 0)
      )
        throw new Error();
      const c = r.counts,
        keys: (keyof DashboardCounts)[] =
          a.role === "INTERNAL_ADMIN"
            ? ["activeCompanies", "pendingCompanies", "orders", "erpExceptions"]
            : a.role === "SALES_STAFF"
              ? [
                  "companies",
                  "openOrders",
                  "awaitingConfirmation",
                  "erpExceptions",
                ]
              : [
                  "openOrders",
                  "fulfillingOrders",
                  "awaitingConfirmation",
                  "deliveredOrders",
                ];
      if (
        keys.some((k) => !Number.isSafeInteger(c[k])) ||
        c.activeCompanies > c.companies ||
        c.pendingCompanies > c.companies ||
        c.openOrders > c.orders ||
        c.fulfillingOrders > c.openOrders ||
        c.awaitingConfirmation > c.openOrders ||
        c.deliveredOrders > c.orders ||
        c.erpExceptions > c.orders ||
        (customer && c.companies !== 1)
      )
        throw new Error();
      const collection = (
        raw: DashboardOrder[],
        limit: number,
        attention = false,
      ) => {
        if (!Array.isArray(raw) || raw.length > limit) throw new Error();
        const rows = raw.map(dashboardOrder);
        if (
          new Set(rows.map((r) => r.id)).size !== rows.length ||
          rows.some(
            (r, i) =>
              (customer && r.companyId !== companyId) ||
              (attention &&
                r.status !== "PENDING_CUSTOMER_CONFIRMATION" &&
                !dashboardExceptionStatuses.includes(r.integrationStatus)) ||
              (i > 0 &&
                (r.createdAt > rows[i - 1]!.createdAt ||
                  (r.createdAt === rows[i - 1]!.createdAt &&
                    r.id < rows[i - 1]!.id))),
          )
        )
          throw new Error();
        return rows;
      };
      return {
        observedAt: new Date(r.observedAt).toISOString(),
        scope:
          a.role === "INTERNAL_ADMIN"
            ? ("portal" as const)
            : a.role === "SALES_STAFF"
              ? ("assigned_companies" as const)
              : ("company" as const),
        companyId,
        metrics: keys.map((key) => ({ key, value: c[key] })),
        recent: collection(r.recent, 6),
        attention: collection(r.attention, 5, true),
      };
    } catch {
      throw new DashboardError();
    }
  };
}
export type Dashboard = ReturnType<typeof createDashboard>;
