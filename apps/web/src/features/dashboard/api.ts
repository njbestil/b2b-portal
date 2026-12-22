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
import { historyStatuses, statusNames } from "../order-history/api";
import { integrationStatuses } from "../admin-operations/api";
import { readAnalytics, checkedCount, type Analytics } from "./analytics";
export const metricDetails = {
  activeCompanies: {
    label: "Active companies",
    hint: "Company status is Active",
  },
  pendingCompanies: {
    label: "Pending companies",
    hint: "Company status is Pending",
  },
  orders: {
    label: "Portal orders",
    hint: "All recorded dates, including drafts",
  },
  erpExceptions: {
    label: "ERP exceptions",
    hint: "Integration is Failed or Retrying",
  },
  companies: {
    label: "Assigned customers",
    hint: "Active companies with a current primary assignment",
  },
  openOrders: {
    label: "Open orders",
    hint: "Pending confirmation, Submitted, Confirmed or Fulfilling",
  },
  awaitingConfirmation: {
    label: "Pending confirmation",
    hint: "Current business status; review before deciding",
  },
  fulfillingOrders: {
    label: "In fulfillment",
    hint: "Business status is Fulfilling",
  },
  deliveredOrders: {
    label: "Completed orders",
    hint: "Business status is Delivered, all recorded dates",
  },
};
export type MetricKey = keyof typeof metricDetails;
export type DashboardOrder = {
  id: string;
  companyId: string;
  companyName: string;
  orderNumber: string | null;
  createdAt: string;
  status: string;
  integrationStatus: string;
  total?: { amount: string; currency: string } | null;
};
export type DashboardException = {
  id: string;
  companyName: string;
  orderNumber: string | null;
  status: "FAILED" | "RETRYING";
  updatedAt: string;
};
export type DashboardCardDetails = {
  companiesAddedThisMonth: number | null;
  applicationsRequiringReview: number | null;
  todayOrderValue: { amount: string; currency: string } | null;
  retryableExceptions: number | null;
};
function cardDetails(value: unknown): DashboardCardDetails | null {
  if (value == null) return null;
  if (!object(value)) throw new RemoteError("unavailable");
  const count = (key: string) => {
    const n = value[key];
    if (n !== null && (!Number.isSafeInteger(n) || (n as number) < 0))
      throw new RemoteError("unavailable");
    return n as number | null;
  };
  if (value.todayOrderValue === undefined) throw new RemoteError("unavailable");
  return {
    companiesAddedThisMonth: count("companiesAddedThisMonth"),
    applicationsRequiringReview: count("applicationsRequiringReview"),
    retryableExceptions: count("retryableExceptions"),
    todayOrderValue: orderValue(value.todayOrderValue),
  };
}
function orderValue(total: unknown) {
  if (total == null) return null;
  if (
    !object(total) ||
    typeof total.amount !== "string" ||
    total.amount.length > 256 ||
    !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(total.amount) ||
    typeof total.currency !== "string" ||
    !/^[A-Z]{3}$/.test(total.currency)
  )
    throw new RemoteError("unavailable");
  return { amount: total.amount, currency: total.currency };
}
export type DashboardData = {
  analytics?: Analytics | null;
  filteredCount?: number;
  cardDetails?: DashboardCardDetails | null;
  observedAt: string;
  scope: "company" | "assigned_companies" | "portal";
  companyId: string | null;
  metrics: { key: MetricKey; value: number }[];
  ordersToday?: number | null;
  erpExceptions?: DashboardException[] | null;
  tradeMetrics?: { key: MetricKey; value: number }[];
  recent: DashboardOrder[];
  attention: DashboardOrder[];
};
export function dashboardOrderLink(
  role: string,
  row: Pick<DashboardOrder, "id" | "companyId">,
) {
  if (!entityId(row.id) || !entityId(row.companyId))
    throw new RemoteError("invalid");
  if (role === "INTERNAL_ADMIN")
    return (
      "/orders?" +
      new URLSearchParams({ companyId: row.companyId, orderId: row.id })
    );
  if (role === "SALES_STAFF")
    return `/customers/${row.companyId}/orders/${row.id}`;
  if (["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(role))
    return "/orders/history/" + row.id;
  throw new RemoteError("forbidden");
}
export function dashboardData(v: unknown, u: SessionUser): DashboardData {
  const admin = u.role === "INTERNAL_ADMIN",
    sales = u.role === "SALES_STAFF",
    customer = ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(u.role),
    scope = admin ? "portal" : sales ? "assigned_companies" : "company",
    company = customer ? u.companyId : null;
  const keys: MetricKey[] = admin
    ? ["activeCompanies", "pendingCompanies", "orders", "erpExceptions"]
    : sales
      ? ["companies", "openOrders", "awaitingConfirmation", "erpExceptions"]
      : [
          "openOrders",
          "fulfillingOrders",
          "awaitingConfirmation",
          "deliveredOrders",
        ];
  if (
    !object(v) ||
    !timestamp(v.observedAt) ||
    v.scope !== scope ||
    v.companyId !== company ||
    !Array.isArray(v.metrics) ||
    v.metrics.length !== 4
  )
    throw new RemoteError("unavailable");
  const metrics = v.metrics.map((m, i) => {
    if (
      !object(m) ||
      m.key !== keys[i] ||
      !Number.isSafeInteger(m.value) ||
      (m.value as number) < 0
    )
      throw new RemoteError("unavailable");
    return { key: keys[i]!, value: m.value as number };
  });
  if (
    admin &&
    v.ordersToday != null &&
    (!Number.isSafeInteger(v.ordersToday) || (v.ordersToday as number) < 0)
  )
    throw new RemoteError("unavailable");
  const tradeKeys: MetricKey[] = [
    "openOrders",
    "fulfillingOrders",
    "awaitingConfirmation",
    "deliveredOrders",
  ];
  const tradeMetrics = admin
    ? (() => {
        if (
          !Array.isArray(v.tradeMetrics) ||
          v.tradeMetrics.length !== tradeKeys.length
        )
          throw new RemoteError("unavailable");
        return v.tradeMetrics.map((m, i) => {
          if (
            !object(m) ||
            m.key !== tradeKeys[i] ||
            !Number.isSafeInteger(m.value) ||
            (m.value as number) < 0
          )
            throw new RemoteError("unavailable");
          return { key: tradeKeys[i]!, value: m.value as number };
        });
      })()
    : undefined;
  const erpExceptions = admin
    ? (() => {
        if (v.erpExceptions === null) return null;
        if (!Array.isArray(v.erpExceptions) || v.erpExceptions.length > 5)
          throw new RemoteError("unavailable");
        const rows: DashboardException[] = v.erpExceptions.map((r) => {
          if (
            !object(r) ||
            !entityId(r.id) ||
            !safeText(r.companyName, 256) ||
            !(r.orderNumber === null || safeText(r.orderNumber, 256)) ||
            !["FAILED", "RETRYING"].includes(r.status as string) ||
            !timestamp(r.updatedAt)
          )
            throw new RemoteError("unavailable");
          return {
            id: r.id,
            companyName: r.companyName,
            orderNumber: r.orderNumber,
            status: r.status as DashboardException["status"],
            updatedAt: r.updatedAt,
          };
        });
        if (
          new Set(rows.map((r) => r.id)).size !== rows.length ||
          rows.some(
            (r, i) =>
              i > 0 &&
              (r.updatedAt > rows[i - 1]!.updatedAt ||
                (r.updatedAt === rows[i - 1]!.updatedAt &&
                  r.id < rows[i - 1]!.id)),
          )
        )
          throw new RemoteError("unavailable");
        return rows;
      })()
    : undefined;
  const list = (raw: unknown, max: number, attention = false) => {
    if (!Array.isArray(raw) || raw.length > max)
      throw new RemoteError("unavailable");
    const rows = raw.map((r) => {
      if (
        !object(r) ||
        !entityId(r.id) ||
        !entityId(r.companyId) ||
        (customer && r.companyId !== company) ||
        !safeText(r.companyName, 256) ||
        !(r.orderNumber === null || safeText(r.orderNumber, 256)) ||
        !timestamp(r.createdAt) ||
        !historyStatuses.includes(
          r.status as (typeof historyStatuses)[number],
        ) ||
        !integrationStatuses.includes(
          r.integrationStatus as (typeof integrationStatuses)[number],
        ) ||
        (attention &&
          r.status !== "PENDING_CUSTOMER_CONFIRMATION" &&
          !["FAILED", "RETRYING"].includes(r.integrationStatus as string))
      )
        throw new RemoteError("unavailable");
      return {
        id: r.id,
        companyId: r.companyId,
        companyName: r.companyName,
        orderNumber: r.orderNumber,
        createdAt: r.createdAt,
        status: r.status as string,
        integrationStatus: r.integrationStatus as string,
        total: orderValue(r.total),
      };
    });
    if (new Set(rows.map((r) => r.id)).size !== rows.length)
      throw new RemoteError("unavailable");
    return rows;
  };
  return {
    observedAt: v.observedAt,
    scope,
    companyId: company,
    metrics,
    ...(admin
      ? {
          cardDetails: cardDetails(v.cardDetails),
          analytics: readAnalytics(v.analytics),
          ...(v.filteredCount === undefined
            ? {}
            : { filteredCount: checkedCount(v.filteredCount) }),
          ordersToday: (v.ordersToday as number | undefined) ?? null,
          tradeMetrics,
          erpExceptions,
        }
      : {}),
    recent: list(v.recent, v.filteredCount === undefined ? 6 : 20),
    attention: list(v.attention, 5, true),
  };
}
export { statusNames };
export class DashboardClient {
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
  async read(s: AbortSignal, query = "") {
    const customer = ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(
      this.user.role,
    );
    if (
      this.user.mustChangePassword ||
      !entityId(this.user.id) ||
      !(
        customer || ["INTERNAL_ADMIN", "SALES_STAFF"].includes(this.user.role)
      ) ||
      (customer ? !entityId(this.user.companyId) : this.user.companyId !== null)
    )
      throw new RemoteError("forbidden");
    return dashboardData(
      await this.transport(
        {
          path: query
            ? "/api/v1/dashboard/orders?" + query
            : "/api/v1/dashboard",
          method: "GET",
        },
        s,
      ),
      this.user,
    );
  }
}
