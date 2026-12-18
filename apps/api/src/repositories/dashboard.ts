import type { ProfileActor } from "./self-profile.js";
import type {
  ActivityFilter,
  ActivityGroup,
  Operations,
} from "../services/dashboard-analytics.js";
import type { OrderSummary } from "./orders.js";
export interface DashboardOrder extends Omit<OrderSummary, "createdByUserId"> {
  readonly companyName: string;
  readonly total?: { amount: string; currency: string } | null;
}
export interface DashboardCounts {
  companies: number;
  activeCompanies: number;
  pendingCompanies: number;
  orders: number;
  ordersToday: number;
  openOrders: number;
  fulfillingOrders: number;
  awaitingConfirmation: number;
  deliveredOrders: number;
  erpExceptions: number;
}
export interface DashboardException {
  id: string;
  companyName: string;
  orderNumber: string | null;
  status: "FAILED" | "RETRYING";
  updatedAt: string;
}
export interface DashboardCardDetails {
  companiesAddedThisMonth: number | null;
  applicationsRequiringReview: number | null;
  todayOrderValue: { amount: string; currency: string } | null;
  retryableExceptions: number | null;
}
export interface DashboardRecord {
  groups?: ActivityGroup[];
  operations?: Operations;
  filteredCount?: number;
  cardDetails?: DashboardCardDetails;

  erpExceptions?: DashboardException[];
  observedAt: string;
  counts: DashboardCounts;
  recent: DashboardOrder[];
  attention: DashboardOrder[];
}
export interface DashboardRepository {
  read(actor: ProfileActor, filter?: ActivityFilter): Promise<DashboardRecord>;
}
