import { DecisionPanel } from "../sales-workspace/OrderPage";
import { ConfirmationDownload } from "../order-history/HistoryPage";
import { Pagination } from "../../shared/Pagination";
import { Drawer } from "../../shared/Drawer";
import { Icon } from "../../shared/Icon";
import { StaffReorder } from "../order-history/StaffReorder";
import { DashboardClient, dashboardOrderLink } from "../dashboard/api";
import { SalesClient } from "../sales-workspace/api";
import { AssistedDraftPage } from "../sales-workspace/AssistedDraftPage";
import { entityId } from "../../shared/remote";
import { useCallback, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { useAuth } from "../authentication/AuthContext";
import { Page } from "../../shell/pages";
import {
  Badge,
  RecordSummary,
  Button,
  Field,
  RefreshButton,
  TableEmptyRow,
} from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { AdminClient } from "../admin-operations/api";
import { OrderHistoryDetails } from "../order-history/HistoryPage";
import {
  emptyFilters,
  statusNames,
  type HistoryFilters,
} from "../order-history/api";
import { processingState } from "../order-processing/api";
import {
  AdminOrdersClient,
  adminOrdersLink,
  adminOrderSelection,
  adminOrderStatuses,
  type AdminDetail,
} from "./api";
import "./admin-orders.css";
const name = (s: string) => statusNames[s] ?? "Draft";
const date = (s: string) =>
  new Date(s).toLocaleString("en-AE", { timeZone: "Asia/Dubai" });
export function AdminOrderDetails({ order: o }: { order: AdminDetail }) {
  return (
    <article className="panel admin-order-detail">
      {o.snapshot ? (
        <>
          <OrderHistoryDetails
            order={{
              id: o.id,
              number: o.orderNumber ?? "Unnumbered order",
              createdAt: o.createdAt,
              status: o.status,
              state: processingState(o.status, o.integrationStatus),
              snapshot: o.snapshot,
            }}
          />
        </>
      ) : (
        <>
          <RecordSummary
            icon="box"
            title={o.orderNumber ?? "Unnumbered order"}
            subtitle={`Created ${date(o.createdAt)} · Dubai`}
          >
            <Badge>{name(o.status)}</Badge>
          </RecordSummary>

          {o.current ? (
            <>
              <h3>Current unsubmitted data</h3>
              <p>
                These saved quantities and delivery selection are mutable.
                Prices and totals have not been recorded as an immutable
                submission.
              </p>
              <p>
                Delivery:{" "}
                {o.current.delivery
                  ? `${o.current.delivery.label} · ${o.current.delivery.address}`
                  : o.current.deliveryAddressId
                    ? `Saved address ${o.current.deliveryAddressId}; address text unavailable`
                    : "No saved delivery selection"}
              </p>
              <div
                className="admin-order-table card-table"
                tabIndex={0}
                role="region"
                aria-label="Saved order items"
              >
                <table>
                  <caption>Saved product references and quantities</caption>
                  <thead>
                    <tr>
                      <th scope="col">Product record</th>
                      <th scope="col">Quantity</th>
                    </tr>
                  </thead>
                  <tbody>
                    {!o.current.items.length && (
                      <TableEmptyRow columns={2}>No saved items.</TableEmptyRow>
                    )}
                    {o.current.items.map((i) => (
                      <tr key={i.id}>
                        <th scope="row">{i.productId}</th>
                        <td>{i.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : null}
        </>
      )}

      <dl className="order-facts">
        <div>
          <dt>Created by</dt>
          <dd>{o.creator?.displayName ?? "Name unavailable"}</dd>
          {o.creator && (
            <small>{o.creator.role.replaceAll("_", " ").toLowerCase()}</small>
          )}
        </div>
        <div>
          <dt>ERP integration</dt>
          <dd>
            <Badge
              tone={o.integrationStatus === "SUCCESS" ? "success" : "neutral"}
            >
              {o.integrationStatus.replaceAll("_", " ")}
            </Badge>
          </dd>
        </div>
      </dl>
      {!o.snapshot && (
        <aside className="order-evidence">
          <strong>{o.current ? "Unsubmitted order" : "Legacy order"}</strong>
          <p>
            {!o.current &&
              "The original submission, items and delivery details are unavailable for this legacy record. "}
            No additional transition times or financial totals are recorded in
            this view.
          </p>
        </aside>
      )}
      <details className="order-refs">
        <summary>Record references</summary>
        <dl>
          <dt>Order ID</dt>
          <dd>{o.id}</dd>
          <dt>Company ID</dt>
          <dd>{o.companyId}</dd>
          <dt>Creator ID</dt>
          <dd>{o.createdByUserId}</dd>
        </dl>
      </details>
      <Link className="button button-secondary" to="/erp-integrations">
        Open ERP integration workspace
      </Link>
      <p className="scope-note">
        Read-only view. Use the dedicated workflows for decisions and retries.
      </p>
    </article>
  );
}
function Takeover({
  company,
  id,
  client,
  actor,
}: {
  company: string;
  id: string;
  client: SalesClient;
  actor: string;
}) {
  const read = useCallback(
    (s: AbortSignal) => client.transfer(company, id, s),
    [client, company, id],
  );
  const { state, reload } = useRemote(read);
  const [reason, setReason] = useState(""),
    [confirmed, setConfirmed] = useState(false),
    [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const navigate = useNavigate(),
    edit = "/orders?compose=" + company + "&draft=" + id;
  if (state.error) return <RemoteFailure error={state.error} reload={reload} />;
  if (!state.data || state.busy)
    return <p role="status">Checking draft ownership...</p>;
  if (state.data.owner === actor)
    return (
      <Link className="button button-primary" to={edit}>
        Edit draft
      </Link>
    );
  if (failed)
    return (
      <div role="alert">
        Ownership could not be verified. Refresh before trying again.{" "}
        <Button
          onClick={() => {
            setReason("");
            setConfirmed(false);
            setFailed(false);
            reload();
          }}
        >
          Refresh ownership
        </Button>
      </div>
    );
  const version = state.data.version;
  return (
    <form
      className="history-notice"
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !confirmed || !reason.trim()) return;
        setBusy(true);
        try {
          await client.transfer(company, id, new AbortController().signal, {
            version,
            reason: reason.trim(),
            confirmed: true,
          });
          navigate(edit);
        } catch {
          setFailed(true);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h3>Take over draft</h3>
      <p>
        The current owner will be notified and will lose editing access. The
        creator and ownership history are retained.
      </p>
      <label className="field">
        Reason for takeover
        <textarea
          required
          maxLength={500}
          value={reason}
          disabled={busy}
          onChange={(e) => setReason(e.target.value)}
        />
      </label>
      <label>
        <input
          type="checkbox"
          required
          checked={confirmed}
          disabled={busy}
          onChange={(e) => setConfirmed(e.target.checked)}
        />{" "}
        I confirm the transfer of editing access to my account.
      </label>
      <div>
        <Button
          type="submit"
          unavailable={busy || !confirmed || !reason.trim()}
        >
          {busy ? "Transferring..." : "Take over and edit"}
        </Button>
      </div>
    </form>
  );
}
function Detail({
  client,
  company,
  id,
}: {
  client: AdminOrdersClient;
  company: string;
  id: string;
}) {
  const { client: session, user } = useAuth();
  const followup = useMemo(
    () => (user ? new SalesClient(session, user, true) : null),
    [session, user],
  );
  const read = useCallback(
      (s: AbortSignal) => client.detail(company, id, s),
      [client, company, id],
    ),
    { state, reload } = useRemote(read);
  return (
    <section aria-label="Selected order">
      <p role="status">{state.busy ? "Loading selected order…" : ""}</p>
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data?.status === "DRAFT" &&
        followup &&
        user &&
        !state.busy &&
        !state.error && (
          <Takeover
            key={id}
            id={id}
            company={company}
            actor={user.id}
            client={followup}
          />
        )}
      {state.data?.snapshot && (
        <StaffReorder
          key={id}
          companyId={company}
          id={id}
          status={state.data.status}
        />
      )}
      {state.data?.snapshot && (
        <ConfirmationDownload
          id={id}
          client={{
            find: async (key, signal) => {
              const o = await client.detail(company, key, signal);
              return {
                order: {
                  ...o,
                  number: o.orderNumber ?? o.id,
                  state: processingState(o.status, o.integrationStatus),
                },
              };
            },
          }}
        />
      )}
      {state.data && <AdminOrderDetails order={state.data} />}
      {followup &&
        state.data &&
        state.data.createdByUserId === user?.id &&
        ["PENDING_CUSTOMER_CONFIRMATION", "REJECTED"].includes(
          state.data.status,
        ) && (
          <DecisionPanel client={followup} companyId={company} orderId={id} />
        )}
    </section>
  );
}
function Orders({
  actorId,
  client,
  company,
  order,
}: {
  client: AdminOrdersClient;
  company: string;
  order: string;
  actorId: string | undefined;
}) {
  const [, setSelection] = useSearchParams();
  const [filters, setFilters] = useState<HistoryFilters>(emptyFilters),
    [applied, setApplied] = useState<HistoryFilters>(emptyFilters),
    [offset, setOffset] = useState(0);
  const read = useCallback(
      (s: AbortSignal) => client.list(company, applied, offset, s),
      [client, company, applied, offset],
    ),
    { state, reload } = useRemote(read);
  return (
    <>
      <form
        className="admin-order-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setOffset(0);
          setApplied({ ...filters });
        }}
      >
        <Field
          label="Search order number"
          maxLength={128}
          value={filters.search}
          onChange={(e) => setFilters({ ...filters, search: e.target.value })}
        />
        <label className="field">
          <span>Order status</span>
          <select
            value={filters.status}
            onChange={(e) => setFilters({ ...filters, status: e.target.value })}
          >
            <option value="all">All statuses</option>
            {adminOrderStatuses.map((s) => (
              <option key={s} value={s}>
                {name(s)}
              </option>
            ))}
          </select>
        </label>
        <Field
          label="Created from (UTC)"
          type="date"
          value={filters.from}
          onChange={(e) => setFilters({ ...filters, from: e.target.value })}
        />
        <Field
          label="Created to (UTC)"
          type="date"
          value={filters.to}
          onChange={(e) => setFilters({ ...filters, to: e.target.value })}
        />
        <Button type="submit">Apply order filters</Button>
        <RefreshButton
          type="button"
          variant="secondary"
          unavailable={state.busy}
          onClick={reload}
          label="Refresh order list"
        />
      </form>
      <p role="status">
        {state.busy
          ? "Loading company orders…"
          : state.data
            ? `${state.data.total} matching orders`
            : ""}
      </p>
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      <div className="admin-orders-layout">
        <section
          className="panel admin-order-list"
          aria-label="Company order list"
        >
          {state.data && !state.data.items.length && <p>No matching orders.</p>}
          <ul>
            {state.data?.items.map((o) => (
              <li key={o.id}>
                <Link
                  to={adminOrdersLink(company, o.id)}
                  aria-haspopup="dialog"
                  aria-current={order === o.id ? "true" : undefined}
                >
                  <strong>{o.orderNumber ?? "Unnumbered order"}</strong>
                  <small>{o.id}</small>
                  <span>
                    {name(o.status)} ·{" "}
                    {o.integrationStatus.replaceAll("_", " ")}
                  </span>
                  <time dateTime={o.createdAt}>
                    {date(o.createdAt)} (Dubai)
                  </time>
                </Link>
                {o.status === "DRAFT" && o.createdByUserId === actorId && (
                  <Link
                    className="button button-secondary"
                    to={"/orders?compose=" + company + "&draft=" + o.id}
                  >
                    Edit draft
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <Pagination
            label="Order pages"
            offset={offset}
            total={state.data?.total ?? 0}
            onPageChange={setOffset}
            busy={state.busy}
          />
        </section>
        {order && (
          <Drawer
            title="Order details"
            onClose={() =>
              setSelection(
                (previous) => {
                  const next = new URLSearchParams(previous);
                  next.delete("orderId");
                  return next;
                },
                { replace: true },
              )
            }
          >
            <Detail
              key={company + order}
              client={client}
              company={company}
              id={order}
            />
          </Drawer>
        )}
      </div>
    </>
  );
}
export function AdminOrdersWorkspace({
  actorId,
  client,
  admin,
}: {
  client: AdminOrdersClient;
  admin: AdminClient;
  actorId?: string;
}) {
  const [q, setQ] = useSearchParams(),
    [creating, setCreating] = useState(q.get("create") === "1"),
    [offset, setOffset] = useState(0),
    read = useCallback(
      (s: AbortSignal) => admin.companies(offset, s),
      [admin, offset],
    ),
    { state, reload } = useRemote(read);
  let selection;
  try {
    const filters = new URLSearchParams(q);
    filters.delete("create");
    selection = adminOrderSelection(filters);
  } catch {
    return (
      <Page title="Orders" description="The company or order link is invalid.">
        <Link to="/orders">Choose a company</Link>
      </Page>
    );
  }
  const { company, order } = selection;
  return (
    <Page
      title="Orders"
      eyebrow="Order management"
      description="Select a company to review its orders or create a draft."
    >
      <section className="panel company-picker">
        {creating ? (
          <Button variant="secondary" onClick={() => setCreating(false)}>
            Cancel order creation
          </Button>
        ) : company &&
          state.data?.items.some(
            (c) => c.id === company && c.status === "ACTIVE",
          ) ? (
          <Link
            className="button button-primary"
            to={"/orders?compose=" + company}
          >
            + Create order
          </Link>
        ) : (
          <Button onClick={() => setCreating(true)}>Create order</Button>
        )}
        <p role="status">{state.busy ? "Loading company directory…" : ""}</p>
        <div role="alert">
          {state.error && <RemoteFailure error={state.error} reload={reload} />}
        </div>
        <label className="field">
          <span>
            {creating
              ? "Choose an active company for the new order"
              : "Company"}
          </span>
          <select
            value={creating ? "" : company}
            onChange={(e) =>
              setQ(
                e.target.value
                  ? creating
                    ? { compose: e.target.value }
                    : { companyId: e.target.value }
                  : {},
              )
            }
          >
            <option value="">Select a company</option>
            {!creating &&
              company &&
              !state.data?.items.some((c) => c.id === company) && (
                <option value={company}>
                  Selected company record {company}
                </option>
              )}
            {state.data?.items.map((c) => (
              <option
                key={c.id}
                value={c.id}
                disabled={creating && c.status !== "ACTIVE"}
              >
                {c.legalName} · {c.status}
              </option>
            ))}
          </select>
        </label>
        {state.data && state.data.total > 20 && (
          <Pagination
            label="Company pages"
            offset={offset}
            total={state.data.total}
            onPageChange={setOffset}
            busy={state.busy}
          />
        )}
      </section>
      {creating ? null : company ? (
        <Orders
          actorId={actorId}
          key={company}
          client={client}
          company={company}
          order={order}
        />
      ) : (
        <p>Select a company to load its orders.</p>
      )}
    </Page>
  );
}
function ActivityOrders({
  client,
  query,
}: {
  client: DashboardClient;
  query: string;
}) {
  const navigate = useNavigate();
  const params = new URLSearchParams(query);
  const offset = Number(params.get("offset") ?? 0);
  const read = useCallback(
    (signal: AbortSignal) => client.read(signal, query),
    [client, query],
  );
  const { state, reload } = useRemote(read);
  function page(start: number) {
    const next = new URLSearchParams(query);
    next.set("offset", String(start));
    return "/orders?" + next;
  }
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const dayFormat = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Dubai",
  });
  const status = params.get("status") ?? "";
  return (
    <Page
      title="Orders"
      eyebrow="Order management"
      description="Non-draft orders by creation date in Dubai"
      actions={
        <Link className="button button-secondary back-link" to="/dashboard">
          Back to dashboard
        </Link>
      }
    >
      {state.busy && <p role="status">Loading orders…</p>}
      {state.error && <RemoteFailure error={state.error} reload={reload} />}
      {state.data && (
        <section className="panel filtered-orders">
          <div className="record-summary">
            <span className="record-symbol">
              <Icon name="clock" />
            </span>
            <div>
              <p className="eyebrow">Order activity</p>
              <h2>{dayFormat.formatRange(new Date(from), new Date(to))}</h2>
            </div>
            <Badge
              tone={
                status === "PENDING_CUSTOMER_CONFIRMATION" ? "warning" : "info"
              }
            >
              {statusNames[status] ?? "All statuses"}
            </Badge>
            <strong className="record-count">
              {state.data.filteredCount}{" "}
              {state.data.filteredCount === 1 ? "order" : "orders"}
            </strong>
          </div>
          <div
            className="card-table"
            tabIndex={0}
            role="region"
            aria-label="Filtered orders"
          >
            <table>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Created</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {state.data.recent.length === 0 && (
                  <TableEmptyRow columns={4}>
                    No orders match these filters.
                  </TableEmptyRow>
                )}
                {state.data.recent.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">
                      <Link to={dashboardOrderLink("INTERNAL_ADMIN", row)}>
                        {row.orderNumber ?? "Unnumbered order"}
                      </Link>
                    </th>
                    <td>{row.companyName}</td>
                    <td>{date(row.createdAt)}</td>
                    <td>
                      <Badge
                        tone={
                          row.status === "CONFIRMED"
                            ? "success"
                            : row.status === "FULFILLING"
                              ? "info"
                              : "neutral"
                        }
                      >
                        {name(row.status)}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(offset > 0 || offset + 6 < (state.data.filteredCount ?? 0)) && (
            <Pagination
              label="Filtered orders pages"
              offset={offset}
              total={state.data.filteredCount ?? 0}
              onPageChange={(n) => navigate(page(n))}
              pageSize={6}
              busy={state.busy}
            />
          )}
        </section>
      )}
    </Page>
  );
}
export function AdminOrdersEntry() {
  const [params] = useSearchParams();
  const compose = params.get("compose");
  const { client, user } = useAuth(),
    adapters = useMemo(
      () =>
        user
          ? {
              drafts: new SalesClient(client, user, true),
              orders: new AdminOrdersClient(client, user),
              activity: new DashboardClient(client, user),
              admin: new AdminClient(client, user),
            }
          : null,
      [client, user],
    );
  if (
    !user ||
    user.role !== "INTERNAL_ADMIN" ||
    user.companyId !== null ||
    user.mustChangePassword ||
    !adapters
  )
    return (
      <Page
        title="Orders"
        description="Sign in with a normal Internal Admin account to inspect orders."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  if (params.has("from") || params.has("to"))
    return (
      <ActivityOrders
        key={user.id + params.toString()}
        client={adapters.activity}
        query={params.toString()}
      />
    );
  if (compose && entityId(compose))
    return (
      <AssistedDraftPage
        key={user.id + compose + (params.get("draft") ?? "")}
        client={adapters.drafts}
        companyId={compose}
      />
    );
  return (
    <AdminOrdersWorkspace
      actorId={user.id}
      key={user.id}
      client={adapters.orders}
      admin={adapters.admin}
    />
  );
}
