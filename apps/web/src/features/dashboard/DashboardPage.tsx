import { useCallback, useMemo, useId } from "react";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import { Badge, Button } from "../../shared/ui";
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
export function DashboardSummary({
  data,
  role,
}: {
  data: DashboardData;
  role: string;
}) {
  const id = useId(),
    admin = role === "INTERNAL_ADMIN",
    sales = role === "SALES_STAFF";
  const pending =
    data.metrics.find((m) => m.key === "pendingCompanies")?.value ?? 0;
  return (
    <>
      <p className="scope-note">
        {data.scope === "company"
          ? "Your company"
          : data.scope === "assigned_companies"
            ? "Currently eligible primary-assigned companies"
            : "All portal companies"}
        . Current status counts across all recorded dates. Recent orders exclude
        drafts.
      </p>
      <section
        aria-label="Current account metrics"
        className="dashboard-metrics"
      >
        {data.metrics.map((m) => (
          <article className="panel dashboard-metric" key={m.key}>
            <span>{metricDetails[m.key].label}</span>
            <strong>{m.value.toLocaleString("en-AE")}</strong>
            <small>{metricDetails[m.key].hint}</small>
          </article>
        ))}
      </section>
      <div className="dashboard-summary-grid">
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
            <Link
              to={sales ? "/customers" : admin ? "/orders" : "/orders/history"}
            >
              Browse orders
            </Link>
          </div>
          {data.recent.length ? (
            <div
              className="dashboard-table"
              tabIndex={0}
              role="region"
              aria-label="Recent order records"
            >
              <table>
                <caption>
                  Up to six latest non-draft orders · dates in Dubai
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Company</th>
                    <th scope="col">Created</th>
                    <th scope="col">Business status</th>
                    <th scope="col">Integration</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">
                        <Link to={dashboardOrderLink(role, r)}>
                          {r.orderNumber ?? "Unnumbered order"}
                        </Link>
                        <small>{r.id}</small>
                      </th>
                      <td>{r.companyName}</td>
                      <td>
                        <time dateTime={r.createdAt}>{date(r.createdAt)}</time>
                      </td>
                      <td>
                        <Badge>{statusNames[r.status]}</Badge>
                      </td>
                      <td>{r.integrationStatus.replaceAll("_", " ")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p>No recent non-draft orders in this scope.</p>
          )}
        </section>
        <aside
          className="panel dashboard-attention"
          aria-labelledby={id + "attention"}
        >
          <p className="eyebrow">Requires attention</p>
          <h2 id={id + "attention"}>Action centre</h2>
          <p>
            Review these records in their existing workflows. A pending status
            does not grant decision authority.
          </p>
          {admin && pending > 0 && (
            <p>
              <Link to="/customer-applications">
                Review pending company records ({pending})
              </Link>
              <small>
                Application review checks each record’s complete evidence.
              </small>
            </p>
          )}
          <ul>
            {data.attention.map((r) => (
              <li key={r.id}>
                <Link to={dashboardOrderLink(role, r)}>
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
                </Link>
              </li>
            ))}
          </ul>
          {!data.attention.length && !(admin && pending > 0) && (
            <p>No matching attention records.</p>
          )}
          <p>
            Shows up to five latest matching orders. Use the full workspace for
            other records.
          </p>
        </aside>
      </div>
      <section
        className="panel dashboard-context"
        aria-labelledby={id + "context"}
      >
        <h2 id={id + "context"}>Your workspace</h2>
        <p>
          Order values appear in recorded order details. Purchase trends and
          frequent-purchase history are unavailable here.
        </p>
        <nav aria-label="Dashboard destinations">
          {admin ? (
            <>
              <Link to="/customers">Customer accounts</Link>
              <Link to="/erp-integrations">ERP integrations</Link>
            </>
          ) : sales ? (
            <Link to="/customers">Assigned customers</Link>
          ) : (
            <>
              <Link to="/catalog">Browse catalogue</Link>
              <Link to="/company">Company account</Link>
            </>
          )}
          <Link to="/notifications">Notifications</Link>
        </nav>
      </section>
    </>
  );
}
function ConnectedDashboard({
  client,
  name,
  role,
}: {
  client: DashboardClient;
  name: string;
  role: string;
}) {
  const read = useCallback((s: AbortSignal) => client.read(s), [client]),
    { state, reload } = useRemote(read);
  return (
    <Page
      title="Dashboard"
      eyebrow="Workspace overview"
      description="Your current operational summary."
    >
      <div className="dashboard-toolbar">
        <p>Welcome, {name}.</p>
        <Button variant="secondary" unavailable={state.busy} onClick={reload}>
          Refresh dashboard
        </Button>
      </div>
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
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data && <DashboardSummary data={state.data} role={role} />}
    </Page>
  );
}
export function DashboardEntry() {
  const { client, user } = useAuth(),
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
      name={user.displayName}
      role={user.role}
    />
  );
}
