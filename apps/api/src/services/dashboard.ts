import type {
  DashboardRepository,
  DashboardOrder,
  DashboardCounts,
  DashboardException,
  DashboardCardDetails,
} from "../repositories/dashboard.js";
import { requirePermission, type AuthorizedActor } from "./authorization.js";
import { statusId } from "./account-status.js";
import { historyStatuses } from "./order-history-filters.js";
import { analytics, type ActivityFilter } from "./dashboard-analytics.js";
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
function orderValue(total: DashboardOrder["total"]) {
  if (total == null) return null;
  if (
    typeof total.amount !== "string" ||
    total.amount.length > 256 ||
    !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(total.amount) ||
    typeof total.currency !== "string" ||
    !/^[A-Z]{3}$/.test(total.currency)
  )
    throw new DashboardError();
  return { amount: total.amount, currency: total.currency };
}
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
    total: orderValue(row.total),
  };
}
function dashboardExceptions(raw: DashboardException[] | undefined) {
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length > 5) throw new DashboardError();
  const rows = raw.map((row) => {
    if (
      !row ||
      !["FAILED", "RETRYING"].includes(row.status) ||
      typeof row.companyName !== "string" ||
      !row.companyName.trim() ||
      row.companyName.length > 256 ||
      !(
        row.orderNumber === null ||
        (typeof row.orderNumber === "string" &&
          !!row.orderNumber.trim() &&
          row.orderNumber.length <= 256)
      ) ||
      typeof row.updatedAt !== "string" ||
      !Number.isFinite(Date.parse(row.updatedAt))
    )
      throw new DashboardError();
    for (const text of [row.companyName, row.orderNumber ?? ""])
      if (
        Array.from(text).some((c) => {
          const n = c.codePointAt(0)!;
          return (
            n < 32 || (n >= 127 && n <= 159) || (n >= 0xd800 && n <= 0xdfff)
          );
        })
      )
        throw new DashboardError();
    return {
      id: statusId(row.id),
      companyName: row.companyName,
      orderNumber: row.orderNumber,
      status: row.status,
      updatedAt: new Date(row.updatedAt).toISOString(),
    };
  });
  if (
    new Set(rows.map((row) => row.id)).size !== rows.length ||
    rows.some(
      (row, i) =>
        i > 0 &&
        (row.updatedAt > rows[i - 1]!.updatedAt ||
          (row.updatedAt === rows[i - 1]!.updatedAt &&
            row.id < rows[i - 1]!.id)),
    )
  )
    throw new DashboardError();
  return rows;
}
function dashboardCardDetails(value: DashboardCardDetails | undefined) {
  if (value === undefined) return null;
  for (const key of [
    "companiesAddedThisMonth",
    "applicationsRequiringReview",
    "retryableExceptions",
  ] as const) {
    if (
      value[key] !== null &&
      (!Number.isSafeInteger(value[key]) || value[key]! < 0)
    )
      throw new DashboardError();
  }
  if (value.todayOrderValue === undefined) throw new DashboardError();
  return {
    companiesAddedThisMonth: value.companiesAddedThisMonth,
    applicationsRequiringReview: value.applicationsRequiringReview,
    retryableExceptions: value.retryableExceptions,
    todayOrderValue: orderValue(value.todayOrderValue),
  };
}
export function createDashboard(repository: DashboardRepository) {
  return async (a: AuthorizedActor, filter?: ActivityFilter) => {
    requirePermission(a, "profile.read");
    if (filter && a.role !== "INTERNAL_ADMIN")
      throw new DashboardError("invalid_input");
    const customer = ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(a.role),
      companyId = customer ? statusId(a.companyId) : null;
    if (!customer && a.companyId !== null) throw new DashboardError();
    const r = await repository.read(
      {
        userId: statusId(a.userId),
        sessionId: statusId(a.sessionId),
        role: a.role,
        companyId,
        accessExpiresAt: a.accessExpiresAt,
      },
      filter,
    );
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
        [
          ...keys,
          "openOrders",
          "fulfillingOrders",
          "awaitingConfirmation",
          "deliveredOrders" as const,
        ].some((k) => !Number.isSafeInteger(c[k as keyof DashboardCounts])) ||
        c.activeCompanies > c.companies ||
        c.pendingCompanies > c.companies ||
        !Number.isSafeInteger(c.ordersToday) ||
        c.ordersToday > c.orders ||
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
        ...(a.role === "INTERNAL_ADMIN"
          ? {
              cardDetails: dashboardCardDetails(r.cardDetails),
              ordersToday: c.ordersToday,
              ...(filter ? { filteredCount: r.filteredCount } : {}),
              ...(r.groups && r.operations
                ? { analytics: analytics(r.groups, r.observedAt, r.operations) }
                : {}),
              tradeMetrics: (
                [
                  "openOrders",
                  "fulfillingOrders",
                  "awaitingConfirmation",
                  "deliveredOrders",
                ] as const
              ).map((key) => ({ key, value: c[key] })),
            }
          : {}),
        ...(a.role === "INTERNAL_ADMIN"
          ? { erpExceptions: dashboardExceptions(r.erpExceptions) }
          : {}),
        recent: collection(r.recent, filter?.limit ?? 6),
        attention: collection(r.attention, 5, true),
      };
    } catch {
      throw new DashboardError();
    }
  };
}
export type Dashboard = ReturnType<typeof createDashboard>;
