import { useLocation } from "react-router";
import { draftRoute } from "./features/order-history/OrderNavigation";
function CustomerOrders() {
  return draftRoute(useLocation().search) ? <DraftEntry /> : <HistoryEntry />;
}
import { CartLink } from "./features/order-drafts/Builder";
import { AdminOrdersEntry } from "./features/admin-orders/AdminOrdersPage";
import { ProfileEntry } from "./features/profile/ProfilePage";
import { AuditEntryPage } from "./features/audit-viewer/AuditPage";
import { NotificationsEntry } from "./features/notifications/NotificationsPage";
import { Inbox } from "./features/customer-confirmations/Inbox";
import { ConfirmationEntry } from "./features/customer-confirmations/ConfirmationPage";
import { ConfigurationEntry } from "./features/portal-configuration/ConfigurationPage";
import { InvoiceEntry } from "./features/invoices/InvoicePage";
import { useEffect, useState } from "react";
import { Navigate, Outlet, Route, Routes } from "react-router";
import {
  canViewPage,
  isRole,
  type Role,
  workspacePages,
} from "./shell/navigation";
import {
  Dashboard,
  DesignSystem,
  FeaturePlaceholder,
  UnavailablePage,
} from "./shell/pages";
import { Brand, WorkspaceLayout } from "./shell/WorkspaceLayout";
import { DashboardEntry } from "./features/dashboard/DashboardPage";

function readPreference(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function savePreference(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    /* A blocked storage policy must not break the shell. */
  }
}

import { ApplicationPage } from "./features/customer-applications/ApplicationPage";
import { ApplicationReceiptPage } from "./features/customer-applications/ApplicationReceiptPage";
import {
  AuthProvider,
  useAuth,
  type PasswordFlows,
} from "./features/authentication/AuthContext";
import { AuthPage } from "./features/authentication/AuthPages";
import { LogoutButton } from "./features/authentication/LogoutButton";
import { SessionClient, type ApiRole } from "./features/authentication/session";
import { DraftEntry } from "./features/order-drafts/DraftPage";
import { SalesEntry } from "./features/sales-workspace/SalesEntry";
import { ProcessingEntry } from "./features/order-processing/ProcessingPage";
import { HistoryEntry } from "./features/order-history/HistoryPage";
import { CatalogEntry } from "./features/catalog/CatalogPage";
import type { CatalogAdapter } from "./features/catalog/api";
import { AdminEntry } from "./features/admin-operations/AdminEntry";
import {
  ApplicationReviewEntry,
  useReviewAdapter,
} from "./features/application-review/ReviewPage";
import type { ReviewAdapter } from "./features/application-review/api";
import { CompanyEntry } from "./features/company-profile/CompanyPage";
import { CompanyUsersEntry } from "./features/company-users/UsersPage";
import type { CompanyAdapter } from "./features/company-profile/api";
import { AddressEntry } from "./features/delivery-addresses/AddressPage";
import { CancellationEntry } from "./features/cancellations/CancellationPage";
import type { AddressAdapter } from "./features/delivery-addresses/api";

function PublicLayout({ application = false }: { application?: boolean }) {
  return (
    <div className="public-layout" data-application={application || undefined}>
      <aside className="public-brand">
        <Brand />
        <div>
          <p className="eyebrow">Built for UAE businesses</p>
          <p className="public-statement">
            Ordering that keeps your operation moving.
          </p>
          <p>
            Company-specific catalogues, agreed pricing, and one reliable place
            for every order.
          </p>
        </div>
        <small>Gulf Provision · Trade portal</small>
      </aside>
      <main id="main-content" className="public-main">
        <Outlet />
      </main>
    </div>
  );
}

export function App({
  initialRole,
  sessionClient,
  passwords,
  catalog,
  applicationReview,
  companyProfile,
  deliveryAddresses,
}: {
  initialRole?: Role;
  sessionClient?: SessionClient;
  passwords?: PasswordFlows;
  catalog?: CatalogAdapter;
  applicationReview?: ReviewAdapter;
  companyProfile?: CompanyAdapter;
  deliveryAddresses?: AddressAdapter;
} = {}) {
  return (
    <AuthProvider
      client={sessionClient}
      passwords={passwords}
      restoreSession={initialRole === undefined}
    >
      <AppRoutes
        initialRole={initialRole}
        catalog={catalog}
        applicationReview={applicationReview}
        companyProfile={companyProfile}
        deliveryAddresses={deliveryAddresses}
      />
    </AuthProvider>
  );
}
const roleNames: Record<ApiRole, Role> = {
  CUSTOMER_ADMIN: "Customer Admin",
  CUSTOMER_USER: "Customer User",
  INTERNAL_ADMIN: "Internal Admin",
  SALES_STAFF: "Sales Staff",
};
function AppRoutes({
  initialRole,
  catalog,
  applicationReview,
  companyProfile,
  deliveryAddresses,
}: {
  initialRole?: Role;
  catalog?: CatalogAdapter;
  applicationReview?: ReviewAdapter;
  companyProfile?: CompanyAdapter;
  deliveryAddresses?: AddressAdapter;
}) {
  const { user, client } = useAuth();
  const review = useReviewAdapter(applicationReview);
  const [previewRole, setRole] = useState<Role>(() => {
    const saved = readPreference("b2b-preview-role");
    return initialRole ?? (isRole(saved) ? saved : "Customer Admin");
  });
  const [dark, setDark] = useState(
    () => readPreference("b2b-preview-theme") === "dark",
  );
  const role = user ? roleNames[user.role] : previewRole;
  useEffect(() => {
    savePreference("b2b-preview-role", previewRole);
  }, [previewRole]);
  useEffect(() => {
    savePreference("b2b-preview-theme", dark ? "dark" : "light");
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [dark]);
  return (
    <Routes>
      <Route element={<PublicLayout application />}>
        <Route path="login" element={<AuthPage key="login" mode="login" />} />

        <Route
          path="forgot-password"
          element={<AuthPage key="forgot" mode="forgot" />}
        />
        <Route
          path="first-login"
          element={<AuthPage key="temporary" mode="temporary" />}
        />
        <Route
          path="reset-password"
          element={<AuthPage key="reset" mode="reset" />}
        />
      </Route>
      <Route element={<PublicLayout application />}>
        <Route path="apply" element={<ApplicationPage />} />
      </Route>
      <Route path="apply/received" element={<ApplicationReceiptPage />} />
      <Route
        element={
          user?.mustChangePassword ? (
            <Navigate to="/first-login" replace />
          ) : client.requiresLogin || (!user && initialRole === undefined) ? (
            <Navigate to="/login" replace />
          ) : (
            <WorkspaceLayout
              key={user?.id ?? role}
              review={review}
              role={role}
              setRole={setRole}
              dark={dark}
              setDark={setDark}
              identity={user ?? undefined}
              cart={
                user && !user.mustChangePassword ? (
                  <CartLink key={user.id} user={user} client={client} />
                ) : undefined
              }
              accountAction={user ? <LogoutButton /> : undefined}
            />
          )
        }
      >
        <Route index element={<Navigate to="/dashboard" replace />} />
        <Route path="orders/processing" element={<ProcessingEntry />} />
        <Route path="orders/confirmations" element={<Inbox />} />
        <Route path="orders/history" element={<HistoryEntry />} />
        <Route
          path="orders/history/:notificationOrderId"
          element={<HistoryEntry />}
        />
        <Route
          path="orders/confirmations/:orderId"
          element={<ConfirmationEntry />}
        />
        {workspacePages.map((page) => (
          <Route
            key={page.path}
            path={page.path}
            element={
              !canViewPage(role, page) ? (
                <UnavailablePage />
              ) : page.path === "/dashboard" ? (
                user ? (
                  <DashboardEntry />
                ) : (
                  <Dashboard role={role} preview />
                )
              ) : page.path === "/orders" &&
                (role === "Customer Admin" || role === "Customer User") ? (
                <CustomerOrders />
              ) : (page.path === "/customers" || page.path === "/orders") &&
                role === "Sales Staff" ? (
                <SalesEntry
                  view={page.path === "/orders" ? "orders" : "customers"}
                />
              ) : page.path === "/orders" && role === "Internal Admin" ? (
                <AdminOrdersEntry />
              ) : page.path === "/customers" && role === "Internal Admin" ? (
                <AdminEntry view="customers" />
              ) : page.path === "/sales-staff" ? (
                <AdminEntry view="staff" />
              ) : page.path === "/erp-integrations" ? (
                <AdminEntry view="integrations" />
              ) : page.path === "/audit-logs" ? (
                <AuditEntryPage />
              ) : page.path === "/notifications" ? (
                <NotificationsEntry />
              ) : page.path === "/invoices" ? (
                <InvoiceEntry />
              ) : page.path === "/catalog" ? (
                <CatalogEntry adapter={catalog} />
              ) : page.path === "/customer-applications" ? (
                <ApplicationReviewEntry adapter={review} />
              ) : page.path === "/profile" ? (
                <ProfileEntry />
              ) : page.path === "/company" ? (
                <CompanyEntry adapter={companyProfile} />
              ) : page.path === "/configuration" ? (
                <ConfigurationEntry />
              ) : page.path === "/users" ? (
                <CompanyUsersEntry />
              ) : (
                <FeaturePlaceholder page={page} />
              )
            }
          />
        ))}
        <Route
          path="customer-applications/:companyId"
          element={<ApplicationReviewEntry adapter={review} />}
        />
        <Route
          path="catalog/:productId"
          element={<CatalogEntry adapter={catalog} />}
        />
        <Route path="design-system" element={<DesignSystem />} />
        <Route
          path="operations/diagnostics"
          element={<AdminEntry view="diagnostics" />}
        />
        <Route path="orders/cancellations" element={<CancellationEntry />} />
        <Route
          path="customers/:salesCompanyId"
          element={<SalesEntry view="customer" />}
        />
        <Route
          path="customers/:salesCompanyId/assisted-order"
          element={<SalesEntry view="draft" />}
        />
        <Route
          path="customers/:salesCompanyId/orders/:salesOrderId"
          element={<SalesEntry view="order" />}
        />
        <Route
          path="company/addresses"
          element={<AddressEntry adapter={deliveryAddresses} />}
        />
        <Route
          path="customers/:scopedCompanyId/addresses"
          element={<AddressEntry adapter={deliveryAddresses} />}
        />
        <Route
          path="customers/:scopedCompanyId/company"
          element={<CompanyEntry adapter={companyProfile} />}
        />
        <Route path="*" element={<UnavailablePage notFound />} />
      </Route>
    </Routes>
  );
}
