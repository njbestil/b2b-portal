import type { AdminCompanyActor } from "./admin-companies.js";
import type { Page, PageRequest } from "./common.js";
import type {
  HistoryFilters,
  OrderHistoryRecord,
  OrderSummary,
} from "./orders.js";
export interface AdminOrderRecord extends OrderHistoryRecord {
  creator: { id: string; displayName: string; role: string } | null;
  current: {
    items: { id: string; productId: string; quantity: string }[];
    delivery: { id: string; label: string; address: string } | null;
    deliveryAddressId: string | null;
  } | null;
}
export interface AdminOrderRepository {
  list(
    a: AdminCompanyActor,
    companyId: string | null,
    page: PageRequest,
    filters: HistoryFilters,
  ): Promise<Page<OrderSummary>>;
  detail(
    a: AdminCompanyActor,
    companyId: string,
    orderId: string,
  ): Promise<AdminOrderRecord | null>;
}
