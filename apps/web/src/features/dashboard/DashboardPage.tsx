import { useLocalRows } from "../../shared/TablePagination";
import { useCallback, useMemo, useId, useState } from "react";
import {
  Actions,
  age,
  Distribution,
  Performance,
  Health,
  Customers,
  activityLink,
} from "./AdminInsights";
import { ConfigurationClient } from "../portal-configuration/api";
import type { Diagnostics } from "../admin-operations/api";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import { Badge, Button, RefreshButton, TableEmptyRow } from "../../shared/ui";
import { Icon } from "../../shared/Icon";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { useAuth } from "../authentication/AuthContext";
import {
  DashboardClient,
  dashboardOrderLink,
  metricDetails,
  statusNames,
  type DashboardData,
} from "./api";
import "./dashboard.css";
const date = (s: string) =>
  new Date(s).toLocaleString("en-AE", { timeZone: "Asia/Dubai" });
const activityDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dubai",
  day: "2-digit",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const activityTones = {
  CONFIRMED: "success",
  FULFILLING: "info",
} as const;
function formatOrderValue(
  value: { amount: string; currency: string },
  minimumDecimals = 0,
) {
  const [whole, fraction = ""] = value.amount.split(".");
  const decimals = fraction.replace(/0+$/, "").padEnd(minimumDecimals, "0");
  return `${value.currency} ${BigInt(whole!).toLocaleString("en-AE")}${decimals ? "." + decimals : ""}`;
}
const adminMetricVisuals = [
  { key: "activeCompanies", icon: "cart", tone: "green" },
  { key: "pendingCompanies", icon: "box", tone: "blue" },
  { key: "orders", icon: "clock", tone: "amber" },
  { key: "erpExceptions", icon: "check", tone: "violet" },
] as const;

export function dashboardGreeting(name: string, now = new Date()) {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dubai",
      hour: "numeric",
      hourCycle: "h23",
    }).format(now),
  );
  const period =
    hour >= 5 && hour < 12
      ? "morning"
      : hour < 18 && hour >= 12
        ? "afternoon"
        : "evening";
  return `Good ${period}, ${name.trim().split(/\s+/)[0] || "there"}`;
}
export function adminMetricDetail(key: string, data: DashboardData) {
  const detail = data.cardDetails;
  if (key === "activeCompanies")
    return detail?.companiesAddedThisMonth == null
      ? "Monthly additions unavailable"
      : `+${detail.companiesAddedThisMonth.toLocaleString("en-AE")} this month`;
  if (
    key === "pendingCompanies" &&
    data.analytics &&
    detail?.applicationsRequiringReview != null
  ) {
    const oldest = data.analytics.operations.oldestApplication;
    return oldest
      ? "Oldest waiting " + age(oldest, data.observedAt)
      : "No applications awaiting review";
  }
  if (key === "pendingCompanies")
    return detail?.applicationsRequiringReview == null
      ? "Review count unavailable"
      : `${detail.applicationsRequiringReview.toLocaleString("en-AE")} require review`;
  if (key === "erpExceptions")
    return detail?.retryableExceptions == null
      ? "Retry availability unavailable"
      : `${detail.retryableExceptions.toLocaleString("en-AE")} retryable`;
  if (key === "orders") {
    if (data.ordersToday === 0) return "No orders yet today";
    const total = detail?.todayOrderValue;
    if (!total) return "Order value unavailable";
    return formatOrderValue(total);
  }
  return "";
}
export function DashboardSummary({
  data,
  role,
  health,
}: {
  data: DashboardData;
  role: string;
  health?: Diagnostics;
}) {
  const local = useLocalRows(data.recent.length, "order");
  const [days, setDays] = useState(30);
  const analytics = role === "INTERNAL_ADMIN" ? data.analytics : null;
  const period = analytics?.periods.find((p) => p.days === days);
  const today = period?.daily[period.days - 1]?.day;
  const links: Record<string, string> = {
    activeCompanies: "/customers?filter=active",
    pendingCompanies: "/customer-applications",
    orders: today ? activityLink(today) : "/orders",
    erpExceptions: "/erp-integrations",
  };
  const id = useId(),
    admin = role === "INTERNAL_ADMIN",
    sales = role === "SALES_STAFF";
  const pending =
    data.metrics.find((m) => m.key === "pendingCompanies")?.value ?? 0;
  const attention = admin
    ? data.attention.filter((r) => r.status === "PENDING_CUSTOMER_CONFIRMATION")
    : data.attention;
  const attentionCount = attention.length + (admin ? pending : 0);
  return (
    <>
      {!admin && (
        <Link className="button button-primary" to="/orders?create=1">
          Create order
        </Link>
      )}
      {!admin && (
        <p className="scope-note">
          {data.scope === "company"
            ? "Your company"
            : data.scope === "assigned_companies"
              ? "Currently eligible primary-assigned companies"
              : "All portal companies"}
          . Current status counts across all recorded dates. Recent orders
          exclude drafts.
        </p>
      )}
      <section
        aria-label={admin ? "Platform overview" : "Current account metrics"}
        className="dashboard-metrics"
      >
        {data.metrics.map((m) => {
          const visual =
            admin && adminMetricVisuals.find((v) => v.key === m.key);
          const applications =
            analytics && m.key === "pendingCompanies"
              ? data.cardDetails?.applicationsRequiringReview
              : null;
          const title =
            admin && m.key === "orders"
              ? "Orders today"
              : applications != null
                ? "Pending applications"
                : metricDetails[m.key].label;
          const count =
            admin && m.key === "orders"
              ? data.ordersToday
              : (applications ?? m.value);
          return (
            <article className="panel dashboard-metric" key={m.key}>
              {admin && (
                <Link
                  className="metric-link"
                  to={links[m.key]!}
                  aria-label={title}
                />
              )}
              {visual && (
                <span className="dashboard-stat-icon" data-tone={visual.tone}>
                  <Icon name={visual.icon} />
                </span>
              )}
              <div className="dashboard-metric-copy">
                <span>{title}</span>
                <strong>
                  {count?.toLocaleString("en-AE") ?? "Unavailable"}
                </strong>
                <small>
                  {admin
                    ? adminMetricDetail(m.key, data)
                    : metricDetails[m.key].hint}
                </small>
              </div>
            </article>
          );
        })}
      </section>
      {period && analytics && (
        <>
          <Performance period={period} select={setDays} />
          <div className="insight-grid">
            <Distribution period={period} />
            <Actions data={data} analytics={analytics} health={health} />
          </div>
        </>
      )}
      <div className={period ? "activity-wide" : "dashboard-summary-grid"}>
        <section
          className="panel dashboard-orders"
          aria-labelledby={id + "recent"}
        >
          <div className="dashboard-panel-head">
            <div>
              <p className="eyebrow">Order activity</p>
              <h2 id={id + "recent"}>
                {admin ? "Latest portal orders" : "Recent orders"}
              </h2>
            </div>
            <Link to={sales || admin ? "/orders" : "/orders/history"}>
              {admin ? (
                <>
                  View all <Icon name="arrow" />
                </>
              ) : (
                "Browse orders"
              )}
            </Link>
          </div>
          <div
            className="dashboard-table card-table"
            tabIndex={0}
            role="region"
            aria-label="Recent order records"
          >
            <table>
              <caption>
                {admin
                  ? "Up to five latest non-draft orders"
                  : "Up to six latest non-draft orders"}{" "}
                · dates in Dubai
              </caption>
              {!admin && (
                <colgroup>
                  <col className="dashboard-order-column" />
                  <col className="dashboard-created-column" />
                  <col className="dashboard-total-column" />
                  <col className="dashboard-status-column" />
                  <col className="dashboard-action-column" />
                </colgroup>
              )}
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  {admin && <th scope="col">Customer</th>}
                  <th scope="col">Created</th>
                  <th scope="col">Total</th>
                  <th scope="col">Status</th>
                  <th scope="col" aria-label="Order details" />
                </tr>
              </thead>
              <tbody>
                {data.recent.length === 0 && (
                  <TableEmptyRow columns={admin ? 6 : 5}>
                    No recent non-draft orders in this scope.
                  </TableEmptyRow>
                )}
                {local.rows(data.recent).map((r) => (
                  <tr key={r.id}>
                    <th scope="row">
                      <Link to={dashboardOrderLink(role, r)}>
                        {r.orderNumber ?? "Unnumbered order"}
                      </Link>
                      {!admin && <small>{r.companyName}</small>}
                    </th>
                    {admin && <td>{r.companyName}</td>}
                    <td>
                      <time dateTime={r.createdAt}>
                        {activityDate
                          .formatToParts(new Date(r.createdAt))
                          .map(({ type, value }) =>
                            type === "dayPeriod" ? value.toUpperCase() : value,
                          )
                          .join("")}
                      </time>
                    </td>
                    <td>
                      {r.total ? formatOrderValue(r.total, 2) : "Unavailable"}
                    </td>
                    <td>
                      <Badge
                        tone={
                          activityTones[r.status as keyof typeof activityTones]
                        }
                      >
                        {statusNames[r.status]}
                      </Badge>
                    </td>
                    <td className="dashboard-order-action">
                      <Link
                        to={dashboardOrderLink(role, r)}
                        aria-label={`View order ${r.orderNumber ?? r.id}`}
                      >
                        <span
                          className="dashboard-order-chevron"
                          aria-hidden="true"
                        />
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {local.footer}
        </section>
        {!period && (
          <aside
            className="panel dashboard-attention"
            aria-labelledby={id + "attention"}
          >
            <div className="dashboard-panel-head">
              <div>
                <p className="eyebrow">Requires attention</p>
                <h2 id={id + "attention"}>Action centre</h2>
              </div>
              {admin && (
                <Badge
                  tone={pending || attention.length ? "warning" : "neutral"}
                >
                  {attentionCount} {attentionCount === 1 ? "item" : "items"}
                </Badge>
              )}
            </div>
            {!admin && (
              <p>
                Review these records in their existing workflows. A pending
                status does not grant decision authority.
              </p>
            )}
            <ul>
              {admin && pending > 0 && (
                <li>
                  <Link
                    to="/customer-applications"
                    className="dashboard-action-item"
                  >
                    <span className="dashboard-action-icon" data-tone="amber">
                      <Icon name="file" />
                    </span>
                    <span className="dashboard-action-copy">
                      <strong>Business application review</strong>
                      <small>{pending} pending company records</small>
                    </span>
                    <Icon name="arrow" />
                  </Link>
                </li>
              )}
              {attention.map((r) => (
                <li key={r.id}>
                  <Link
                    to={dashboardOrderLink(role, r)}
                    className="dashboard-action-item"
                  >
                    {admin && (
                      <span
                        className="dashboard-action-icon"
                        data-tone={
                          r.status === "PENDING_CUSTOMER_CONFIRMATION"
                            ? "amber"
                            : "blue"
                        }
                      >
                        <Icon
                          name={
                            r.status === "PENDING_CUSTOMER_CONFIRMATION"
                              ? "cart"
                              : "pulse"
                          }
                        />
                      </span>
                    )}
                    <span className="dashboard-action-copy">
                      <strong>
                        {r.status === "PENDING_CUSTOMER_CONFIRMATION"
                          ? "Customer confirmation pending"
                          : "ERP processing exception"}
                      </strong>
                      <span>
                        {r.companyName} · {r.orderNumber ?? "Unnumbered order"}
                      </span>
                      <small>
                        {statusNames[r.status]} ·{" "}
                        {r.integrationStatus.replaceAll("_", " ")}
                      </small>
                    </span>
                    {admin && <Icon name="arrow" />}
                  </Link>
                </li>
              ))}
            </ul>
            {!attention.length && !(admin && pending > 0) && (
              <div className="dashboard-empty">
                {admin && <Icon name="check" />}
                <p>No matching attention records.</p>
              </div>
            )}
            <p className="dashboard-attention-note">
              Shows up to five latest matching orders. Use the full workspace
              for other records.
            </p>
          </aside>
        )}
      </div>
      {period && analytics && (
        <div className="insight-grid">
          <Customers period={period} />
          <Health ops={analytics.operations} health={health} />
        </div>
      )}
    </>
  );
}
function ConnectedDashboard({
  client,
  configuration,
  name,
  role,
}: {
  client: DashboardClient;
  configuration: ConfigurationClient | null;
  name: string;
  role: string;
}) {
  const read = useCallback(
      async (s: AbortSignal) => {
        const [summary, config] = await Promise.all([
          client.read(s),
          configuration?.read(s).catch(() => null),
        ]);
        return { ...summary, health: config?.health };
      },
      [client, configuration],
    ),
    { state, reload } = useRemote(read);
  const admin = role === "INTERNAL_ADMIN";
  const page = (
    <Page
      title={admin ? dashboardGreeting(name) : "Dashboard"}
      eyebrow={
        admin
          ? new Intl.DateTimeFormat("en-AE", {
              timeZone: "Asia/Dubai",
              weekday: "long",
              day: "numeric",
              month: "long",
            }).format(new Date())
          : "Workspace overview"
      }
      description={
        admin
          ? "Here’s today’s platform operations summary."
          : "Your current operational summary."
      }
      actions={
        admin ? (
          <div className="dashboard-header-actions">
            <Link className="button button-primary" to="/orders?create=1">
              <Icon name="plus" />
              Create order
            </Link>
            <Link className="button button-primary" to="/customer-applications">
              <Icon name="file" />
              Review applications
            </Link>
            <Button
              variant="secondary"
              className="icon-button"
              aria-label="Refresh dashboard"
              title="Refresh dashboard"
              unavailable={state.busy}
              onClick={reload}
            >
              <Icon name="refresh" />
            </Button>
          </div>
        ) : undefined
      }
    >
      <div className="dashboard-toolbar">
        {admin ? (
          <p className="dashboard-updated" role="status">
            {state.busy ? (
              "Loading your current summary…"
            ) : state.data ? (
              <>
                Checked{" "}
                <time dateTime={state.data.observedAt}>
                  {date(state.data.observedAt)}
                </time>{" "}
                (Dubai)
              </>
            ) : (
              ""
            )}
          </p>
        ) : (
          <p>Welcome, {name}.</p>
        )}
        {!admin && (
          <RefreshButton
            variant="secondary"
            unavailable={state.busy}
            onClick={reload}
            label="Refresh dashboard"
          />
        )}
      </div>
      {!admin && (
        <p role="status">
          {state.busy ? (
            "Loading your current summary…"
          ) : state.data ? (
            <>
              <time dateTime={state.data.observedAt}>
                Checked {date(state.data.observedAt)}
              </time>{" "}
              (Dubai)
            </>
          ) : (
            ""
          )}
        </p>
      )}
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data && (
        <DashboardSummary
          data={state.data}
          role={role}
          health={state.data.health}
        />
      )}
    </Page>
  );
  return admin ? <div className="admin-dashboard">{page}</div> : page;
}
export function DashboardEntry() {
  const { client, user } = useAuth(),
    configuration = useMemo(
      () =>
        user?.role === "INTERNAL_ADMIN"
          ? new ConfigurationClient(client, user)
          : null,
      [client, user],
    ),
    adapter = useMemo(
      () => (user ? new DashboardClient(client, user) : null),
      [client, user],
    );
  if (!user || user.mustChangePassword || !adapter)
    return (
      <Page
        title="Dashboard"
        description="Sign in to see your current account summary."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return (
    <ConnectedDashboard
      key={user.id}
      client={adapter}
      configuration={configuration}
      name={user.displayName}
      role={user.role}
    />
  );
}
