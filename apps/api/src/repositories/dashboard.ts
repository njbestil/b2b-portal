import type { ProfileActor } from "./self-profile.js";
import type { OrderSummary } from "./orders.js";
export interface DashboardOrder extends Omit<OrderSummary, "createdByUserId"> {
  readonly companyName: string;
}
export interface DashboardCounts {
  companies: number;
  activeCompanies: number;
  pendingCompanies: number;
  orders: number;
  openOrders: number;
  fulfillingOrders: number;
  awaitingConfirmation: number;
  deliveredOrders: number;
  erpExceptions: number;
}
export interface DashboardRecord {
  observedAt: string;
  counts: DashboardCounts;
  recent: DashboardOrder[];
  attention: DashboardOrder[];
}
export interface DashboardRepository {
  read(actor: ProfileActor): Promise<DashboardRecord>;
}
