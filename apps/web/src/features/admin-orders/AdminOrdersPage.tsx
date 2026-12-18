import { SalesClient } from "../sales-workspace/api";
import { AssistedDraftPage } from "../sales-workspace/AssistedDraftPage";
import { entityId } from "../../shared/remote";
import { useCallback, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useAuth } from "../authentication/AuthContext";
import { Page } from "../../shell/pages";
import { Badge, Button, Field } from "../../shared/ui";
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
      <p>
        Creator:{" "}
        {o.creator
          ? `${o.creator.displayName} · ${o.creator.role.replaceAll("_", " ")}`
          : "Name unavailable"}{" "}
        <small>Record {o.createdByUserId}</small>
      </p>
      {o.snapshot ? (
        <>
          <p>Immutable submission record</p>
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
          <h2>{o.orderNumber ?? "Unnumbered order"}</h2>
          <p>Order record {o.id}</p>
          <Badge>{name(o.status)}</Badge>
          <p>Integration: {o.integrationStatus.replaceAll("_", " ")}</p>
          <p>
            Created <time dateTime={o.createdAt}>{date(o.createdAt)}</time>{" "}
            (Dubai)
          </p>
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
                className="admin-order-table"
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
                    {o.current.items.map((i) => (
                      <tr key={i.id}>
                        <th scope="row">{i.productId}</th>
                        <td>{i.quantity}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {!o.current.items.length && <p>No saved items.</p>}
            </>
          ) : (
            <p>
              Immutable submission, saved item and delivery evidence are
              unavailable for this legacy record.
            </p>
          )}
          <p>
            No additional transition times or financial totals are recorded in
            this view.
          </p>
        </>
      )}
      <p>
        Order record {o.id} · Company {o.companyId}
      </p>
      <Link to="/erp-integrations">Open ERP integration workspace</Link>
      <p className="scope-note">
        Read-only inspection. Business decisions and retries retain their
        existing protected workflows.
      </p>
    </article>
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
  const read = useCallback(
      (s: AbortSignal) => client.detail(company, id, s),
      [client, company, id],
    ),
    { state, reload } = useRemote(read);
  return (
    <section aria-label="Selected order">
      <Button variant="secondary" unavailable={state.busy} onClick={reload}>
        Refresh selected order
      </Button>
      <p role="status">{state.busy ? "Loading selected order…" : ""}</p>
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data && <AdminOrderDetails order={state.data} />}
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
        <Button
          type="button"
          variant="secondary"
          unavailable={state.busy}
          onClick={reload}
        >
          Refresh order list
        </Button>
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
          <nav aria-label="Order pages">
            <Button
              variant="secondary"
              unavailable={state.busy || offset === 0}
              onClick={() => setOffset((n) => Math.max(0, n - 20))}
            >
              Previous orders
            </Button>
            <Button
              variant="secondary"
              unavailable={
                state.busy ||
                !state.data ||
                offset + 20 >= state.data.total ||
                offset + 20 > 100000
              }
              onClick={() => setOffset((n) => n + 20)}
            >
              Next orders
            </Button>
          </nav>
        </section>
        {order ? (
          <Detail
            key={company + order}
            client={client}
            company={company}
            id={order}
          />
        ) : (
          <p>Select an order to inspect its saved evidence.</p>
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
  const [creating, setCreating] = useState(false),
    [q, setQ] = useSearchParams(),
    [offset, setOffset] = useState(0),
    read = useCallback(
      (s: AbortSignal) => admin.companies(offset, s),
      [admin, offset],
    ),
    { state, reload } = useRemote(read);
  let selection;
  try {
    selection = adminOrderSelection(q);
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
          <option value="">Select a company</option>
          {company && !state.data?.items.some((c) => c.id === company) && (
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
      <nav className="admin-order-company-pages" aria-label="Company pages">
        <Button
          variant="secondary"
          unavailable={state.busy || offset === 0}
          onClick={() => setOffset((n) => Math.max(0, n - 20))}
        >
          Previous companies
        </Button>
        <Button
          variant="secondary"
          unavailable={
            state.busy ||
            !state.data ||
            offset + 20 >= state.data.total ||
            offset + 20 > 100000
          }
          onClick={() => setOffset((n) => n + 20)}
        >
          Next companies
        </Button>
      </nav>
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
