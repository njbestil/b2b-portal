import { attachmentRouter, type createAttachments } from "./po-attachments.js";
import { createAdminOrdersRouter } from "./admin-orders-route.js";
import type { AdminOrders } from "./services/admin-orders.js";
import { createSelfProfileRouter } from "./self-profile-route.js";
import type { SelfProfileService } from "./services/self-profile.js";
import { createAuditQueryRouter } from "./audit-query-route.js";
import { createNotificationInboxRouter } from "./notification-inbox-route.js";
import type { NotificationInboxService } from "./services/notification-inbox.js";
import type { AuditQueryService } from "./services/audit-query.js";
import { createCustomerConfirmationRouter } from "./customer-confirmation-route.js";
import type { CustomerConfirmationService } from "./services/customer-confirmations.js";
import { createInvoiceDocumentRouter } from "./invoice-document-route.js";
import type { InvoiceDocuments } from "./services/invoice-documents.js";
import { createIntegrationMonitorRouter } from "./integration-monitor-route.js";
import type { IntegrationMonitorService } from "./services/integration-monitor.js";
import { createManualRetryRouter } from "./manual-retry-route.js";
import type { ManualRetry } from "./infrastructure/postgres-manual-retry.js";
import { createFulfillmentRouter } from "./fulfillment-route.js";
import type { FulfillmentService } from "./services/fulfillment.js";
import { createAdminSalesAssignmentRouter } from "./admin-sales-assignment-route.js";
import type { AdminSalesAssignmentService } from "./services/admin-sales-assignments.js";
import { createSalesStaffRouter } from "./sales-staff-route.js";
import { createCancellationRouter } from "./cancellation-route.js";
import { createCancellationStatusRouter } from "./cancellation-status-route.js";
import type { CancellationStatusReader } from "./services/cancellation-status.js";
import type { SalesStaffService } from "./services/sales-staff.js";
import { createPasswordResetRouter } from "./password-reset-route.js";
import type { PasswordResetService } from "./services/password-reset.js";
import { createApplicationReviewRouter } from "./application-review-route.js";
import type { ApplicationRepository } from "./repositories/applications.js";
import type { ApplicationDecisionService } from "./services/application-decisions.js";
import express from "express";
import { createRequestGuard, securityHeaders } from "./security-middleware.js";
import { createOrderDraftRouter } from "./order-draft-route.js";
import { createSalesDraftRouter } from "./sales-draft-route.js";
import { createConfirmationRequestRouter } from "./confirmation-request-route.js";
import type { ConfirmationRequestService } from "./services/confirmation-requests.js";
import type {
  SalesDraftService,
  AdminDraftService,
} from "./services/order-drafts.js";
import type { OrderDraftService } from "./services/order-drafts.js";
import { createCompanyProfileRouter } from "./company-profile-route.js";
import type { CompanyProfileService } from "./services/company-profiles.js";
import { createDeliveryAddressRouter } from "./delivery-address-route.js";
import type { DeliveryAddressService } from "./services/delivery-addresses.js";
import { createCustomerUsersRouter } from "./customer-users-route.js";
import type { CustomerUserService } from "./services/customer-users.js";
import { createTenantRouter } from "./tenant-route.js";
import type { RepositoryPorts } from "./repositories/index.js";
import { createAdminCompaniesRouter } from "./admin-companies-route.js";
import type { AdminCompanyRepository } from "./repositories/admin-companies.js";
import { createPortalConfigurationRouter } from "./portal-configuration-route.js";
import { createDiagnosticsRouter } from "./diagnostics-route.js";
import type { DiagnosticsService } from "./services/diagnostics.js";
import { createAccountStatusRouter } from "./account-status-route.js";
import type { AccountStatusService } from "./services/account-status.js";
import { createLoginRouter, type LoginHandler } from "./login-route.js";
import { createSessionRouter } from "./session-route.js";
import { createPasswordChangeRouter } from "./password-change-route.js";
import type { PasswordChangeHandler } from "./services/password-change.js";
import { createLogoutRouter } from "./logout-route.js";
import type { BrowserSessionOptions } from "./browser-session.js";
import type { SessionService } from "./services/sessions.js";
import type { HealthResponse, StorageProvider } from "@b2b-portal/contracts";
import { createHealthReporter, type HealthChecks } from "./health.js";
import { createDashboardRouter } from "./dashboard-route.js";
import type { Dashboard } from "./services/dashboard.js";
import { createLogger, type Logger, requestLogging } from "./logging.js";
import {
  errorHandler,
  notFoundHandler,
  requestIdFor,
  requestIdMiddleware,
  sendSuccess,
} from "./http.js";

import {
  createApplicationRouter,
  type ApplicationHandler,
} from "./application-route.js";
import { createSalesCompaniesRouter } from "./sales-companies-route.js";
import { createSalesCustomerDetailRouter } from "./sales-customer-detail-route.js";
import type { SalesAssignmentRepository } from "./repositories/sales-assignments.js";

import { createInvoiceRouter } from "./invoice-route.js";
import { createOrderNotesRouter } from "./order-notes-route.js";
import type { OrderNotesService } from "./services/order-notes.js";
import type { InvoiceQueries } from "./services/invoices.js";
interface AppOptions {
  browserSession?: BrowserSessionOptions;
  adminOrders?: AdminOrders;
  selfProfile?: SelfProfileService;
  notificationInbox?: NotificationInboxService;
  auditQuery?: AuditQueryService;
  manualRetry?: ManualRetry;
  orderCancellation?: import("./infrastructure/postgres-cancellation.js").OrderCancellation;
  fulfillment?: FulfillmentService;
  integrationMonitor?: IntegrationMonitorService;
  diagnostics?: DiagnosticsService;
  adminCompanies?: AdminCompanyRepository;
  invoices?: InvoiceQueries;
  invoiceDocuments?: InvoiceDocuments;
  orderNotes?: OrderNotesService;
  attachments?: ReturnType<typeof createAttachments>;
  orderDrafts?: OrderDraftService;
  salesDrafts?: SalesDraftService;
  adminDrafts?: AdminDraftService;
  confirmationRequests?: ConfirmationRequestService;
  customerConfirmations?: CustomerConfirmationService;
  orderSubmission?: import("./infrastructure/postgres-order-submission.js").OrderSubmission;
  companyProfiles?: CompanyProfileService;
  cancellationStatus?: CancellationStatusReader;
  deliveryAddresses?: DeliveryAddressService;
  adminSalesAssignments?: AdminSalesAssignmentService;
  salesStaff?: SalesStaffService;
  customerUsers?: CustomerUserService;
  accountStatus?: AccountStatusService;
  passwordReset?: PasswordResetService;
  companyRepositories?: RepositoryPorts;
  pendingApplication?: ApplicationRepository["pending"];
  applicationReview?: ApplicationDecisionService;
  passwordChange?: PasswordChangeHandler;
  applications?: ApplicationHandler;
  sessions?: SessionService;
  sessionLogin?: SessionService["login"];
  login?: LoginHandler;
  logger?: Logger;
  healthChecks?: HealthChecks;
  dashboard?: Dashboard;
  healthTimeoutMs?: number;
  storageProvider?: StorageProvider;
  salesAssignments?: SalesAssignmentRepository;
}

export function createApp(options: AppOptions = {}) {
  const logger = options.logger ?? createLogger();
  const reportHealth = createHealthReporter(
    options.healthChecks,
    options.healthTimeoutMs,
    options.storageProvider,
  );
  const app = express();
  app.disable("x-powered-by");
  app.use(requestIdMiddleware);
  app.use(requestLogging(logger));
  app.use(securityHeaders);
  app.use(createRequestGuard());
  app.use(createAdminOrdersRouter(options.sessions, options.adminOrders));
  app.use(createSelfProfileRouter(options.sessions, options.selfProfile));
  app.use(createAuditQueryRouter(options.sessions, options.auditQuery));
  app.use(
    createNotificationInboxRouter(options.sessions, options.notificationInbox),
  );
  app.use(createManualRetryRouter(options.sessions, options.manualRetry));
  app.use(
    createCancellationRouter(options.sessions, options.orderCancellation),
  );
  app.use(
    createCancellationStatusRouter(
      options.sessions,
      options.cancellationStatus,
    ),
  );
  if (options.login)
    app.use(
      createLoginRouter(
        options.login,
        Date.now,
        options.sessionLogin,
        options.browserSession,
      ),
    );
  if (options.applications)
    app.use(createApplicationRouter(options.applications));
  app.use(createSessionRouter(options.sessions, options.browserSession));
  app.use(createPasswordChangeRouter(options.passwordChange));
  app.use(createLogoutRouter(options.sessions, options.browserSession));
  app.use(createPasswordResetRouter(options.passwordReset));
  app.use(
    createApplicationReviewRouter(
      options.sessions,
      options.pendingApplication,
      options.applicationReview,
    ),
  );
  app.use(createAdminCompaniesRouter(options.sessions, options.adminCompanies));
  app.use(createDiagnosticsRouter(options.sessions, options.diagnostics));
  app.use(
    createPortalConfigurationRouter(options.sessions, options.diagnostics),
  );
  app.use(
    createIntegrationMonitorRouter(
      options.sessions,
      options.integrationMonitor,
    ),
  );
  app.use(createFulfillmentRouter(options.sessions, options.fulfillment));
  app.use(createOrderNotesRouter(options.sessions, options.orderNotes));
  app.use(createAccountStatusRouter(options.sessions, options.accountStatus));
  app.use(
    createAdminSalesAssignmentRouter(
      options.sessions,
      options.adminSalesAssignments,
    ),
  );
  app.use(createSalesStaffRouter(options.sessions, options.salesStaff));
  app.use(attachmentRouter(options.sessions, options.attachments));
  app.use(createSalesDraftRouter(options.sessions, options.salesDrafts));
  app.use(
    createSalesDraftRouter(options.sessions, options.adminDrafts, "admin"),
  );
  app.use(
    createConfirmationRequestRouter(
      options.sessions,
      options.confirmationRequests,
    ),
  );
  app.use(createCustomerUsersRouter(options.sessions, options.customerUsers));
  app.use(
    createDeliveryAddressRouter(options.sessions, options.deliveryAddresses),
  );
  app.use(
    createCompanyProfileRouter(options.sessions, options.companyProfiles),
  );
  app.use(
    createOrderDraftRouter(
      options.sessions,
      options.orderDrafts,
      options.orderSubmission,
    ),
  );
  app.use(
    createCustomerConfirmationRouter(
      options.sessions,
      options.customerConfirmations,
    ),
  );
  app.use(createInvoiceRouter(options.sessions, options.invoices));
  app.use(
    createInvoiceDocumentRouter(options.sessions, options.invoiceDocuments),
  );
  app.use(express.json({ limit: "16kb", inflate: false }));
  app.use(createDashboardRouter(options.sessions, options.dashboard));
  app.use(createTenantRouter(options.sessions, options.companyRepositories));
  app.use(
    createSalesCompaniesRouter(options.sessions, options.salesAssignments),
  );
  app.use(
    createSalesCustomerDetailRouter(
      options.sessions,
      options.companyProfiles,
      options.companyRepositories,
    ),
  );

  app.get("/", (_request, response) => {
    sendSuccess(response, { service: "b2b-portal-api" });
  });

  app.get("/health", async (_request, response) => {
    response.setHeader("Cache-Control", "no-store");
    const health = await reportHealth();
    const requestId = requestIdFor(response);
    logger(health.status === "up" ? "info" : "warn", {
      event: "health.checked",
      requestId,
      health,
    });
    if (health.status === "up") {
      sendSuccess(response, health);
      return;
    }
    const body: HealthResponse = {
      success: false,
      error: {
        code: "SERVICE_NOT_READY",
        message: "Required dependencies are not ready.",
        details: health,
      },
      requestId,
    };
    response.status(503).json(body);
  });

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
