import { adminOrderGroups } from "@b2b-portal/contracts";
import { StaffCancellation } from "../cancellations/CancellationPage";
import { DecisionPanel } from "../sales-workspace/OrderPage";
import { PurchaseOrder } from "../order-drafts/PurchaseOrder";
import { ConfirmationDownload } from "../order-history/HistoryPage";
import { Pagination } from "../../shared/Pagination";
import { Drawer } from "../../shared/Drawer";
import { Icon } from "../../shared/Icon";
import { StaffReorder } from "../order-history/StaffReorder";
import { DashboardClient, dashboardOrderLink } from "../dashboard/api";
import { SalesClient } from "../sales-workspace/api";
import { AssistedDraftPage } from "../sales-workspace/AssistedDraftPage";
import { entityId } from "../../shared/remote";
import {
  useCallback,
  useMemo,
  useState,
  useEffect,
  type ReactNode,
} from "react";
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
      {state.data && (
        <StaffCancellation
          company={company}
          order={{
            id: id,
            number: state.data.orderNumber ?? id,
            status: state.data.status,
          }}
        />
      )}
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
      {state.data && state.data.status !== "DRAFT" && (
        <PurchaseOrder key={id} company={company} id={id} />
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
const views = [
  { status: "all", label: "All orders", members: adminOrderStatuses },
  {
    status: "PENDING_CUSTOMER_CONFIRMATION",
    label: "Requires action",
    members: ["PENDING_CUSTOMER_CONFIRMATION"],
  },
  { status: "OPEN", label: "Open", members: adminOrderGroups.OPEN },
  {
    status: "COMPLETED",
    label: "Completed",
    members: adminOrderGroups.COMPLETED,
  },
  { status: "DRAFT", label: "Drafts", members: ["DRAFT"] },
];
type ListFilters = HistoryFilters & { source?: string; creator?: string };
function Orders({
  actorId,
  client,
  company,
  order,
  filters,
  update,
  picker,
  directory,
  create,
}: {
  actorId?: string;
  client: AdminOrdersClient;
  company: string;
  order: string;
  filters: ListFilters;
  update: (next: ListFilters) => void;
  picker: ReactNode;
  directory: ReactNode;
  create: ReactNode;
}) {
  const [, setSelection] = useSearchParams();
  const [applied, setApplied] = useState<ListFilters>(filters),
    [offset, setOffset] = useState(0);
  function change(next: ListFilters) {
    update(next);
    setOffset(0);
    setApplied(next);
  }
  useEffect(() => {
    if (filters === applied) return;
    const timer = setTimeout(() => {
      setOffset(0);
      setApplied(filters);
    }, 350);
    return () => clearTimeout(timer);
  }, [filters, applied]);
  const read = useCallback(
      (s: AbortSignal) => client.list(company, applied, offset, s),
      [client, company, applied, offset],
    ),
    { state, reload } = useRemote(read);
  return (
    <div className="admin-order-workspace">
      <Page
        title="Orders"
        eyebrow="Order management"
        description="Track, review and manage orders across companies."
        actions={
          <div className="order-heading-actions">
            <RefreshButton
              unavailable={state.busy}
              onClick={reload}
              label="Refresh order list"
            />
            {create}
          </div>
        }
      >
        <form
          className="admin-order-filters"
          onSubmit={(e) => {
            e.preventDefault();
            change({ ...filters });
          }}
        >
          <label className="order-search">
            <span className="visually-hidden">Search order number</span>
            <Icon name="search" />
            <input
              type="search"
              placeholder="Search by order number"
              maxLength={128}
              value={filters.search}
              onChange={(e) => update({ ...filters, search: e.target.value })}
            />
          </label>
          {picker}
          <label className="field">
            <span>
              From<span className="visually-hidden"> (UTC)</span>
            </span>
            <input
              type="date"
              value={filters.from}
              onChange={(e) => change({ ...filters, from: e.target.value })}
            />
          </label>
          <label className="field">
            <span>
              To<span className="visually-hidden"> (UTC)</span>
            </span>
            <input
              type="date"
              value={filters.to}
              onChange={(e) => change({ ...filters, to: e.target.value })}
            />
          </label>
          <label className="field">
            <span className="visually-hidden">Order status</span>
            <select
              value={filters.status}
              onChange={(e) => change({ ...filters, status: e.target.value })}
            >
              <option value="all">All statuses</option>
              {Object.hasOwn(adminOrderGroups, filters.status) && (
                <option value={filters.status}>
                  {filters.status === "OPEN"
                    ? "Open orders"
                    : "Completed orders"}
                </option>
              )}
              {adminOrderStatuses.map((s) => (
                <option key={s} value={s}>
                  {name(s)}
                </option>
              ))}
            </select>
          </label>
        </form>
        {directory}
        <div className="order-view-bar">
          <div className="order-views" role="group" aria-label="Order views">
            {views.map(({ status, label, members }) => (
              <button
                key={status}
                type="button"
                aria-pressed={filters.status === status}
                onClick={() => change({ ...filters, status })}
              >
                {label}{" "}
                <strong>
                  {state.data
                    ? members.reduce(
                        (n, key) => n + (state.data?.counts[key] ?? 0),
                        0,
                      )
                    : "…"}
                </strong>
              </button>
            ))}
          </div>
          <details className="order-extra">
            <summary>
              More filters{filters.creator || filters.source ? " •" : ""}
            </summary>
            <div>
              {" "}
              <Field
                label="Creator name"
                maxLength={160}
                value={filters.creator ?? ""}
                onChange={(e) =>
                  update({ ...filters, creator: e.target.value })
                }
              />
              <label className="field">
                <span>Source</span>
                <select
                  value={filters.source ?? ""}
                  onChange={(e) =>
                    update({ ...filters, source: e.target.value })
                  }
                >
                  <option value="">All sources</option>
                  {[
                    "PORTAL",
                    "PHONE",
                    "WHATSAPP",
                    "EMAIL",
                    "WALK_IN",
                    "PURCHASE_ORDER",
                    "INTERNAL",
                    "OTHER",
                  ].map((s) => (
                    <option key={s} value={s}>
                      {s.replaceAll("_", " ")}
                    </option>
                  ))}
                </select>
              </label>
              <Button
                variant="secondary"
                onClick={() => change({ ...filters, creator: "", source: "" })}
              >
                Clear extra filters
              </Button>
            </div>
          </details>
        </div>
        <p role="status">
          {state.busy
            ? "Loading company orders…"
            : state.data
              ? `${state.data.total} matching order${state.data.total === 1 ? "" : "s"}`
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
            <div
              className="card-table"
              role="region"
              aria-label="Order results"
              tabIndex={0}
            >
              <table>
                <thead>
                  <tr>
                    {[
                      "Order",
                      "Customer",
                      "Creator",
                      "Source",
                      "Created (Dubai)",
                      "Total",
                      "Status",
                      "Action",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {state.data && !state.data.items.length && (
                    <TableEmptyRow columns={8}>
                      No matching orders.
                    </TableEmptyRow>
                  )}
                  {state.data?.items.map((o) => (
                    <tr key={o.id}>
                      <th scope="row">
                        {o.orderNumber ?? "Order " + o.id.slice(0, 8)}
                      </th>
                      <td>{o.customer ?? "—"}</td>
                      <td>{o.creatorName ?? "—"}</td>
                      <td>{o.source?.replaceAll("_", " ") ?? "—"}</td>
                      <td>{date(o.createdAt)}</td>
                      <td>
                        {o.amount && o.currency
                          ? o.currency + " " + o.amount
                          : "—"}
                      </td>
                      <td>
                        <Badge tone="neutral">{name(o.status)}</Badge>
                      </td>
                      <td>
                        <Link
                          className="button button-secondary"
                          aria-haspopup="dialog"
                          aria-label={"View " + (o.orderNumber ?? o.id)}
                          to={adminOrdersLink(o.companyId, o.id)}
                        >
                          View
                        </Link>
                        {o.status === "DRAFT" &&
                          o.createdByUserId === actorId && (
                            <Link
                              className="button button-secondary"
                              to={
                                "/orders?compose=" +
                                o.companyId +
                                "&draft=" +
                                o.id
                              }
                            >
                              Edit draft
                            </Link>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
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
      </Page>
    </div>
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
  const [filters, update] = useState<ListFilters>(emptyFilters);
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
  const picker = (
    <label className="field">
      <span className={creating ? undefined : "visually-hidden"}>
        {creating ? "Choose an active company for the new order" : "Company"}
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
        <option value="">
          {creating ? "Select a company" : "All companies"}
        </option>
        {!creating &&
          company &&
          !state.data?.items.some((c) => c.id === company) && (
            <option value={company}>Selected company record {company}</option>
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
  );
  const directory = (
    <>
      <p className="visually-hidden" role="status">
        {state.busy ? "Loading company directory…" : ""}
      </p>
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data && state.data.total > 20 && (
        <Pagination
          label="Company pages"
          offset={offset}
          total={state.data.total}
          onPageChange={setOffset}
          busy={state.busy}
        />
      )}
    </>
  );
  if (creating)
    return (
      <Page
        title="Create order"
        eyebrow="Order management"
        description="Choose an active company to start a new order."
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              setCreating(false);
              if (q.has("create")) setQ({});
            }}
          >
            Cancel order creation
          </Button>
        }
      >
        <section className="panel company-picker">
          {picker}
          {directory}
        </section>
      </Page>
    );
  const create =
    company &&
    state.data?.items.some((c) => c.id === company && c.status === "ACTIVE") ? (
      <Link className="button button-primary" to={"/orders?compose=" + company}>
        <Icon name="plus" />
        Create order
      </Link>
    ) : (
      <Button icon="plus" onClick={() => setCreating(true)}>
        Create order
      </Button>
    );
  return (
    <Orders
      actorId={actorId}
      key={company}
      client={client}
      company={company}
      order={order}
      filters={filters}
      update={update}
      picker={picker}
      directory={directory}
      create={create}
    />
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
