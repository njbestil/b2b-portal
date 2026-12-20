import type { AdminOrderRepository } from "../repositories/admin-orders.js";
import { createPostgresAdminOrders } from "./postgres-admin-orders.js";
import { createJsonAdminOrders } from "./json/admin-orders.js";
import type { SelfProfileRepository } from "../repositories/self-profile.js";
import { createPostgresSelfProfile } from "./postgres-self-profile.js";
import { createJsonSelfProfile } from "./json/self-profile.js";
import type { AuditQueryRepository } from "../repositories/audit-query.js";
import type { NotificationInboxRepository } from "../repositories/notification-inbox.js";
import { createPostgresNotificationInbox } from "./postgres-notification-inbox.js";
import { createJsonNotificationInbox } from "./json/notification-inbox.js";
import { createPostgresAuditQuery } from "./postgres-audit-query.js";
import { createJsonAuditQuery } from "./json/audit-query.js";
import type { DashboardRepository } from "../repositories/dashboard.js";
import { createPostgresDashboard } from "./postgres-dashboard.js";
import { createJsonDashboard } from "./json/dashboard.js";
import type { CustomerConfirmations } from "../repositories/customer-confirmations.js";
import { createPostgresCustomerConfirmations } from "./postgres-customer-confirmations.js";
import { createJsonCustomerConfirmations } from "./json/customer-confirmations.js";
import type { IntegrationMonitorRepository } from "../repositories/integration-monitor.js";
import type { OrderNotesRepository } from "../repositories/order-notes.js";
import { createPostgresOrderNotes } from "./postgres-order-notes.js";
import { createJsonOrderNotes } from "./json/order-notes.js";
import { createPostgresIntegrationMonitor } from "./postgres-integration-monitor.js";
import { createUnavailableIntegrationMonitor } from "./unavailable-integration-monitor.js";
import type { FulfillmentRepository } from "../repositories/fulfillment.js";
import { createPostgresFulfillment } from "./postgres-fulfillment.js";
import { createPostgresCancellation } from "./postgres-cancellation.js";
import {
  createJsonCancellation,
  createJsonCancellationStatus,
} from "./json/cancellation.js";
import {
  createPostgresManualRetry,
  type ManualRetry,
} from "./postgres-manual-retry.js";
import { createJsonFulfillment } from "./json/fulfillment.js";
import { createPostgresCancellationStatus } from "./postgres-cancellation-status.js";
import type { CancellationStatusRepository } from "../repositories/cancellation-status.js";
import type { AdminSalesAssignmentRepository } from "../repositories/admin-sales-assignments.js";
import { createPostgresAdminSalesAssignments } from "./postgres-admin-sales-assignments.js";
import { createJsonAdminSalesAssignments } from "./json/admin-sales-assignments.js";
import type { SalesStaffRepository } from "../repositories/sales-staff.js";
import { createPostgresSalesStaff } from "./postgres-sales-staff.js";
import { createJsonSalesStaff } from "./json/sales-staff.js";
import { createPostgresInvoices } from "./postgres-invoices.js";
import { createJsonInvoices } from "./json/invoices.js";
import type { AdminCompanyRepository } from "../repositories/admin-companies.js";
import { createPostgresAdminCompanies } from "./postgres-admin-companies.js";
import { createJsonAdminCompanies } from "./json/admin-companies.js";
import type { AccountStatusRepository } from "../repositories/account-status.js";
import type { CustomerUserRepository } from "../repositories/customer-users.js";
import { createPostgresCustomerUsers } from "./postgres-customer-users.js";
import { createJsonCustomerUsers } from "./json/customer-users.js";
import { createJsonAccountStatus } from "./json/account-status.js";
import { createPostgresAccountStatus } from "./postgres-account-status.js";
import type { SalesAssignmentRepository } from "../repositories/sales-assignments.js";
import { createJsonSalesAssignments } from "./json/sales-assignments.js";
import { createPostgresSalesAssignments } from "./postgres-sales-assignments.js";
import type { PasswordResetRepository } from "../repositories/password-reset.js";
import { createJsonPasswordReset } from "./json/password-reset.js";
import { createPostgresPasswordReset } from "./postgres-password-reset.js";
import type { StorageProvider } from "@b2b-portal/contracts";
import type { PostgresEnvironment } from "@b2b-portal/config/server";
import type { HealthProbe } from "../health.js";
import type { Logger } from "../logging.js";
import type { RepositoryPorts } from "../repositories/index.js";
import { createPostgres } from "./postgres.js";
import {
  createPostgresRepositories,
  postgresReadinessSql,
} from "./postgres-repositories.js";
import { createJsonRepositories } from "./json/repositories.js";
import { collectionFiles } from "./json/schema.js";
import type { JsonCollection } from "./json/models.js";
import type { InternalNotesRepository } from "../repositories/internal-notes.js";
import { createPostgresInternalNotes } from "./postgres-internal-notes.js";
import { createJsonInternalNotes } from "./json/internal-notes.js";
import type { AuditRepository } from "../repositories/audit.js";
import { createPostgresAudit } from "./postgres-audit.js";
import { createJsonAudit } from "./json/audit.js";
import type { AuthenticationRepository } from "../repositories/authentication.js";
import { createJsonAuthentication } from "./json/authentication.js";
import { createPostgresAuthentication } from "./postgres-authentication.js";
import type { SessionRepository } from "../repositories/sessions.js";
import { createPostgresSessions } from "./postgres-sessions.js";
import { createJsonSessions } from "./json/sessions.js";
import { JsonSecurityCoordinator } from "./json/security.js";
import type { PasswordChangeRepository } from "../repositories/password-change.js";
import { createJsonPasswordChange } from "./json/password-change.js";
import { createPostgresPasswordChange } from "./postgres-password-change.js";

import type { NotificationRepository } from "../repositories/notifications.js";
import type { BusinessNotificationSource } from "../repositories/business-notifications.js";
import { createPostgresBusinessNotifications } from "./postgres-business-notifications.js";
import { createJsonBusinessNotifications } from "./json/business-notifications.js";
import { createPostgresNotifications } from "./postgres-notifications.js";
import { createJsonNotifications } from "./json/notifications.js";

import type { ApplicationRepository } from "../repositories/applications.js";
import type { OrderDraftRepository } from "../repositories/order-drafts.js";
import { createPostgresOrderDrafts } from "./postgres-order-drafts.js";
import { createPostgresConfirmationRequests } from "./postgres-confirmation-requests.js";
import { createJsonConfirmationRequests } from "./json/confirmation-requests.js";
import type { ConfirmationRequests } from "../repositories/confirmation-requests.js";
import { createPostgresOrderSubmission } from "./postgres-order-submission.js";
import { createPostgresRetryingGateway } from "./postgres-submission-retry.js";
import type { SubmissionRetryPolicy } from "./submission-retry-config.js";
import { createJsonOrderDrafts } from "./json/order-drafts.js";
import type { CompanyProfileRepository } from "../repositories/company-profiles.js";
import { createPostgresCompanyProfiles } from "./postgres-company-profiles.js";
import { createJsonCompanyProfiles } from "./json/company-profiles.js";
import type { DeliveryAddressRepository } from "../repositories/delivery-addresses.js";
import { createPostgresDeliveryAddresses } from "./postgres-delivery-addresses.js";
import { createJsonDeliveryAddresses } from "./json/delivery-addresses.js";
import type { ApplicationReviewRepository } from "../repositories/application-reviews.js";
import { createPostgresApplicationReviews } from "./postgres-application-reviews.js";
import { createJsonApplicationReviews } from "./json/application-reviews.js";
import { createPostgresApplications } from "./postgres-applications.js";
import { createJsonApplications } from "./json/applications.js";
import { recoverCancellationPublication } from "./json/cancellation-publication.js";

export interface StorageRuntime {
  readonly adminOrders: AdminOrderRepository;
  readonly selfProfile: SelfProfileRepository;
  readonly notificationInbox: NotificationInboxRepository;
  readonly auditQuery: AuditQueryRepository;
  readonly createManualRetry?: (gateway: {
    send(
      request: import("./mock-submission-adapter.js").MockSubmissionRequest,
    ): Promise<import("./mock-submission-adapter.js").MockSubmissionResult>;
  }) => ManualRetry;
  readonly createOrderCancellation?: (gateway?: {
    cancel(
      input: import("./mock-cancellation-adapter.js").CancellationRequest,
    ): Promise<import("./mock-cancellation-adapter.js").CancellationDecision>;
  }) => import("./postgres-cancellation.js").OrderCancellation;
  readonly integrationMonitor: IntegrationMonitorRepository;
  readonly fulfillment: FulfillmentRepository;
  readonly databaseConfigured: boolean;
  readonly dashboard: DashboardRepository;
  readonly databaseHealth?: HealthProbe;
  readonly createOrderSubmission?: (
    source: import("../repositories/catalog-sync.js").CatalogSource,
    minimum: { amount: string; currency: string },
    gateway: {
      send(
        request: import("./mock-submission-adapter.js").MockSubmissionRequest,
      ): Promise<import("./mock-submission-adapter.js").MockSubmissionResult>;
    },
    retryPolicy?: SubmissionRetryPolicy,
  ) => import("./postgres-order-submission.js").OrderSubmission;
  readonly adminCompanies: AdminCompanyRepository;
  readonly invoices: import("../repositories/invoices.js").InvoiceRepository;
  readonly orderDrafts: OrderDraftRepository;
  readonly confirmationRequests: ConfirmationRequests;
  readonly customerConfirmations: CustomerConfirmations;
  readonly companyProfiles: CompanyProfileRepository;
  readonly deliveryAddresses: DeliveryAddressRepository;
  readonly adminSalesAssignments: AdminSalesAssignmentRepository;
  readonly salesStaff: SalesStaffRepository;
  readonly customerUsers: CustomerUserRepository;
  readonly accountStatus: AccountStatusRepository;
  readonly salesAssignments: SalesAssignmentRepository;
  readonly passwordResets: PasswordResetRepository;
  readonly passwordChanges: PasswordChangeRepository;
  readonly applications: ApplicationRepository;
  readonly applicationReviews: ApplicationReviewRepository;
  readonly sessions: SessionRepository;
  readonly notifications: NotificationRepository;
  readonly businessNotificationSource: BusinessNotificationSource;
  readonly authentication: AuthenticationRepository;
  readonly provider: StorageProvider;
  readonly repositories: RepositoryPorts;
  readonly internalNotes: InternalNotesRepository;
  readonly orderNotes: OrderNotesRepository;
  readonly audit: AuditRepository;
  readonly cancellationStatus?: CancellationStatusRepository;
  readonly health: HealthProbe;
  close(): Promise<void>;
}

async function reachable(
  probe: HealthProbe,
  timeoutMs: number,
): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve(false);
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      Promise.resolve()
        .then(() => probe(controller.signal))
        .then(
          (up) => up === true,
          () => false,
        ),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Select exactly once. Repository errors and health checks never reselect. */
export async function selectStorage(
  options: {
    postgres?: PostgresEnvironment;
    jsonDirectory: string;
    startupTimeoutMs: number;
    logger: Logger;
    requireSessions?: boolean;
    requirePasswordResets?: boolean;
    requireSalesAssignments?: boolean;
  },
  makePostgres: typeof createPostgres = createPostgres,
): Promise<StorageRuntime> {
  if (
    !Number.isInteger(options.startupTimeoutMs) ||
    options.startupTimeoutMs < 1 ||
    options.startupTimeoutMs > 60_000
  )
    throw new RangeError("Storage startup timeout must be 1–60000 ms.");
  let retirement = Promise.resolve();
  if (options.postgres) {
    const postgres = makePostgres(options.postgres, options.logger);
    if (await reachable(postgres.health, options.startupTimeoutMs)) {
      const sessions = createPostgresSessions(postgres.pool);
      const salesAssignments = createPostgresSalesAssignments(postgres.pool);
      const passwordResets = createPostgresPasswordReset(postgres.pool);
      options.logger("info", {
        event: "storage.selected",
        provider: "postgresql",
        reason: "postgres_reachable",
      });
      return Object.freeze({
        integrationMonitor: createPostgresIntegrationMonitor(postgres.pool),
        createManualRetry: (gateway: {
          send(
            request: import("./mock-submission-adapter.js").MockSubmissionRequest,
          ): Promise<
            import("./mock-submission-adapter.js").MockSubmissionResult
          >;
        }) => createPostgresManualRetry(postgres.pool, gateway),
        databaseConfigured: true,
        databaseHealth: postgres.health,
        adminCompanies: createPostgresAdminCompanies(postgres.pool),
        invoices: createPostgresInvoices(postgres.pool),
        cancellationStatus: createPostgresCancellationStatus(postgres.pool),
        provider: "postgresql",
        sessions,
        passwordChanges: createPostgresPasswordChange(postgres.pool),
        passwordResets,
        accountStatus: createPostgresAccountStatus(postgres.pool),
        adminSalesAssignments: createPostgresAdminSalesAssignments(
          postgres.pool,
        ),
        salesStaff: createPostgresSalesStaff(postgres.pool),
        selfProfile: createPostgresSelfProfile(postgres.pool),
        adminOrders: createPostgresAdminOrders(postgres.pool),
        customerUsers: createPostgresCustomerUsers(postgres.pool),
        salesAssignments,
        repositories: createPostgresRepositories(postgres.pool),
        dashboard: createPostgresDashboard(postgres.pool),
        authentication: createPostgresAuthentication(postgres.pool),
        internalNotes: createPostgresInternalNotes(postgres.pool),
        orderNotes: createPostgresOrderNotes(postgres.pool),
        audit: createPostgresAudit(postgres.pool),
        auditQuery: createPostgresAuditQuery(postgres.pool),
        notifications: createPostgresNotifications(postgres.pool),
        notificationInbox: createPostgresNotificationInbox(postgres.pool),
        businessNotificationSource: createPostgresBusinessNotifications(
          postgres.pool,
        ),
        applications: createPostgresApplications(postgres.pool),
        fulfillment: createPostgresFulfillment(postgres.pool),
        createOrderCancellation: (gateway?: {
          cancel(
            input: import("./mock-cancellation-adapter.js").CancellationRequest,
          ): Promise<
            import("./mock-cancellation-adapter.js").CancellationDecision
          >;
        }) => createPostgresCancellation(postgres.pool, gateway),
        orderDrafts: createPostgresOrderDrafts(postgres.pool),
        confirmationRequests: createPostgresConfirmationRequests(postgres.pool),
        customerConfirmations: createPostgresCustomerConfirmations(
          postgres.pool,
        ),
        createOrderSubmission: (
          source: import("../repositories/catalog-sync.js").CatalogSource,
          minimum: { amount: string; currency: string },
          gateway: {
            supportsDelivery?: () => Promise<boolean>;
            send(
              request: import("./mock-submission-adapter.js").MockSubmissionRequest,
            ): Promise<
              import("./mock-submission-adapter.js").MockSubmissionResult
            >;
          },
          retryPolicy?: SubmissionRetryPolicy,
        ) =>
          createPostgresOrderSubmission(
            postgres.pool,
            source,
            minimum,
            retryPolicy
              ? createPostgresRetryingGateway(
                  postgres.pool,
                  gateway,
                  retryPolicy,
                )
              : gateway,
            gateway.supportsDelivery,
          ),
        companyProfiles: createPostgresCompanyProfiles(postgres.pool),
        deliveryAddresses: createPostgresDeliveryAddresses(postgres.pool),
        applicationReviews: createPostgresApplicationReviews(postgres.pool),
        health: async (signal: AbortSignal) =>
          (await postgres.probe(signal, postgresReadinessSql)) &&
          !signal.aborted &&
          (!options.requireSessions || (await sessions.ready())) &&
          (!options.requirePasswordResets || (await passwordResets.ready())) &&
          (!options.requireSalesAssignments ||
            (await salesAssignments.ready())),
        close: () => postgres.close(),
      });
    }
    // Start cleanup immediately, but a late bounded pg acquisition must not keep
    // JSON startup waiting. Shutdown still owns/awaits this same retirement.
    retirement = Promise.resolve().then(() => postgres.close());
    void retirement.catch(() =>
      options.logger("error", { event: "storage.cleanup_failed" }),
    );
  }
  const security = new JsonSecurityCoordinator(options.jsonDirectory);
  const notifications = createJsonNotifications(options.jsonDirectory);
  const store = security.store,
    sessions = createJsonSessions(security);
  const passwordResets = createJsonPasswordReset(security);
  const salesAssignments = createJsonSalesAssignments(security);
  const applications = createJsonApplications(
    options.jsonDirectory,
    store,
    undefined,
    security,
  );
  const applicationReviews = createJsonApplicationReviews(security);
  const cancellationReady = await recoverCancellationPublication(
    security.directory,
  ).then(
    () => true,
    () => {
      options.logger("error", { event: "cancellations.recovery_failed" });
      return false;
    },
  );
  if (cancellationReady)
    await applicationReviews.recover().catch(() =>
      options.logger("error", {
        event: "application_reviews.recovery_failed",
      }),
    );
  if (cancellationReady)
    await applications
      .recover()
      .catch(() =>
        options.logger("error", { event: "applications.recovery_failed" }),
      );
  const health: HealthProbe = async (signal) => {
    if (signal.aborted) return false;
    try {
      await Promise.all(
        (Object.keys(collectionFiles) as JsonCollection[]).map((name) =>
          store.read(name),
        ),
      );
      return (
        !signal.aborted &&
        (!options.requireSessions || (await sessions.ready())) &&
        (!options.requirePasswordResets || (await passwordResets.ready())) &&
        (!options.requireSalesAssignments || (await salesAssignments.ready()))
      );
    } catch {
      return false;
    }
  };
  options.logger(options.postgres ? "warn" : "info", {
    event: "storage.selected",
    provider: "json",
    reason: options.postgres ? "postgres_unavailable" : "postgres_unconfigured",
  });
  return Object.freeze({
    integrationMonitor: createUnavailableIntegrationMonitor(),
    databaseConfigured: options.postgres !== undefined,
    adminCompanies: createJsonAdminCompanies(security),
    auditQuery: createJsonAuditQuery(security),
    invoices: createJsonInvoices(security),
    cancellationStatus: createJsonCancellationStatus(security),
    createOrderCancellation: (
      gateway?: Parameters<typeof createJsonCancellation>[1],
    ) => createJsonCancellation(security, gateway),
    provider: "json",
    sessions,
    passwordChanges: createJsonPasswordChange(security),
    accountStatus: createJsonAccountStatus(security),
    adminSalesAssignments: createJsonAdminSalesAssignments(security),
    salesStaff: createJsonSalesStaff(security),
    selfProfile: createJsonSelfProfile(security),
    adminOrders: createJsonAdminOrders(security),
    customerUsers: createJsonCustomerUsers(security),
    passwordResets,
    salesAssignments,
    repositories: createJsonRepositories(store),
    dashboard: createJsonDashboard(security),
    authentication: createJsonAuthentication(store),
    internalNotes: createJsonInternalNotes(options.jsonDirectory, security),
    orderNotes: createJsonOrderNotes(security),
    audit: createJsonAudit(options.jsonDirectory, security),
    notifications,
    notificationInbox: createJsonNotificationInbox(security, notifications),
    businessNotificationSource: createJsonBusinessNotifications(
      security,
      notifications,
    ),
    applications,
    fulfillment: createJsonFulfillment(security),
    orderDrafts: createJsonOrderDrafts(security),
    confirmationRequests: createJsonConfirmationRequests(security),
    customerConfirmations: createJsonCustomerConfirmations(security),
    companyProfiles: createJsonCompanyProfiles(security),
    deliveryAddresses: createJsonDeliveryAddresses(security),
    applicationReviews,
    health,
    close: () => retirement,
  });
}
