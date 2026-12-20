export type {
  IntegrationTransactionSummary,
  IntegrationMonitorListResult,
  IntegrationMonitorDetailResult,
} from "./integration-monitor.js";
export type { FulfillmentResult } from "./fulfillment.js";
export type { AdminSalesAssignmentResult } from "./admin-sales-assignments.js";
export type { SalesStaffResult } from "./sales-staff.js";
export type { ApiFailure, ApiResponse, ApiSuccess } from "./api.js";
export type { CustomerUserResult } from "./customer-users.js";
export type { AccountStatusResult } from "./account-status.js";
export type {
  PortalCompany,
  PortalCustomerUser,
  PortalProduct,
  PortalOrder,
  PortalPage,
  CustomerCatalogProduct,
  CustomerCatalogPage,
} from "./portal-reads.js";
export type {
  PasswordResetRequestResult,
  PasswordResetResult,
  LoginResult,
  SessionTokenResult,
  PasswordChangeResult,
  LogoutResult,
} from "./authentication.js";
export type {
  DependencyHealth,
  StorageProvider,
  HealthReport,
  HealthResponse,
} from "./health.js";
export type { SalesCompanyPage } from "./sales-companies.js";
export type { PortalInvoice, PortalInvoicePage } from "./invoices.js";

export type { AdminDiagnostics } from "./diagnostics.js";

// Admin list groups are filters only, never persisted order statuses.
export const adminOrderGroups = {
  OPEN: ["SUBMITTED", "CONFIRMED", "FULFILLING"],
  COMPLETED: ["DELIVERED", "CANCELLED", "REJECTED"],
} as const;
