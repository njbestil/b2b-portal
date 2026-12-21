import { Icon } from "../../shared/Icon";
import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router";
import { Page } from "../../shell/pages";
import { Badge, Button, Field, RefreshButton } from "../../shared/ui";
import { entityId } from "../../shared/remote";
import { useRemote } from "../../shared/remote-ui";
import type { SalesClient, Contact, Product, SalesOrder } from "./api";
import { SalesStatus, SalesPaging, SalesPanel } from "./shared";
export function SalesContacts({
  client,
  companyId,
  select,
  busy = false,
}: {
  client: SalesClient;
  companyId: string;
  select?: (contact: Contact | null) => void;
  busy?: boolean;
}) {
  const [offset, setOffset] = useState(0),
    read = useCallback(
      (s: AbortSignal) => client.contacts(companyId, offset, s),
      [client, companyId, offset],
    ),
    { state, reload } = useRemote(read),
    [chosen, setChosen] = useState("");
  return (
    <SalesPanel title="Portal contacts">
      <SalesStatus state={state} reload={reload} />
      {state.data && (
        <>
          <ul className="sales-record-list">
            {state.data.items.map((c) => (
              <li key={c.id}>
                <strong>{c.displayName}</strong>
                <span>
                  {c.role.replaceAll("_", " ")} · {c.status}
                </span>
                {select && c.status === "ACTIVE" && (
                  <label className="check-row">
                    <input
                      type="radio"
                      name="confirmation-contact"
                      disabled={busy || state.busy}
                      checked={chosen === c.id}
                      onChange={() => {
                        setChosen(c.id);
                        select(c);
                      }}
                    />
                    Select {c.displayName} for confirmation
                  </label>
                )}
              </li>
            ))}
          </ul>
          {!state.data.items.length && <p>No customer contacts found.</p>}
          <SalesPaging
            offset={offset}
            total={state.data.total}
            busy={busy || state.busy}
            setOffset={(n) => {
              setOffset(n);
              setChosen("");
              select?.(null);
            }}
          />
        </>
      )}
    </SalesPanel>
  );
}
export function SalesCatalog({
  client,
  companyId,
  render,
}: {
  client: SalesClient;
  companyId: string;
  render?: (product: Product) => React.ReactNode;
}) {
  const [offset, setOffset] = useState(0),
    read = useCallback(
      (s: AbortSignal) => client.catalog(companyId, offset, s),
      [client, companyId, offset],
    ),
    { state, reload } = useRemote(read);
  return (
    <SalesPanel title="Customer catalogue">
      <SalesStatus state={state} reload={reload} />
      {state.data && (
        <>
          <ul className="sales-record-list">
            {state.data.items.map((p) => (
              <li key={p.id}>
                <strong>{p.name}</strong>
                <span>
                  {p.sku} · Minimum {p.minimumOrderQuantity} {p.sellingUom}
                </span>
                <span>
                  {p.price
                    ? `${p.price.currency} ${p.price.amount} / ${p.sellingUom}`
                    : "Price unavailable"}
                </span>
                {p.availableQuantity !== undefined && (
                  <span>Available: {p.availableQuantity ?? "Unknown"}</span>
                )}
                {render?.(p)}
              </li>
            ))}
          </ul>
          {!state.data.items.length && <p>No eligible products found.</p>}
          <SalesPaging
            offset={offset}
            total={state.data.total}
            busy={state.busy}
            setOffset={setOffset}
          />
        </>
      )}
    </SalesPanel>
  );
}
export function SalesOrderSummary({ order }: { order: SalesOrder }) {
  return (
    <div className="sales-order-summary">
      <strong>{order.orderNumber ?? order.id}</strong>
      <span>
        <Badge>{order.status.replaceAll("_", " ")}</Badge> · Integration:{" "}
        {order.integrationStatus.replaceAll("_", " ")}
      </span>
      <time dateTime={order.createdAt}>
        {new Date(order.createdAt).toLocaleString("en-AE")}
      </time>
    </div>
  );
}
function SalesOrders({
  client,
  companyId,
}: {
  client: SalesClient;
  companyId: string;
}) {
  const [offset, setOffset] = useState(0),
    [draftId, setDraftId] = useState(""),
    navigate = useNavigate(),
    read = useCallback(
      (s: AbortSignal) => client.orders(companyId, offset, s),
      [client, companyId, offset],
    ),
    { state, reload } = useRemote(read);
  return (
    <SalesPanel title="Customer order history">
      <SalesStatus state={state} reload={reload} />
      {state.data && (
        <>
          <ul className="sales-record-list">
            {state.data.items.map((o) => (
              <li key={o.id}>
                <SalesOrderSummary order={o} />
                <Link
                  to={
                    o.status === "DRAFT"
                      ? `/customers/${companyId}/assisted-order?draft=${o.id}`
                      : `/customers/${companyId}/orders/${o.id}`
                  }
                >
                  {o.status === "DRAFT" ? "Open own draft" : "View order"}
                </Link>
              </li>
            ))}
          </ul>
          {!state.data.items.length && <p>No company orders found.</p>}
          <SalesPaging
            offset={offset}
            total={state.data.total}
            busy={state.busy}
            setOffset={setOffset}
          />
        </>
      )}
      <p>
        You can edit only drafts you created. Keep the draft link to resume it
        later. Customer confirmation freezes an assisted order.
      </p>
      <form
        className="sales-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (entityId(draftId))
            navigate(`/customers/${companyId}/assisted-order?draft=${draftId}`);
        }}
      >
        <Field
          label="Resume assisted draft by ID"
          value={draftId}
          onChange={(e) => setDraftId(e.target.value)}
          maxLength={36}
          required
          pattern="[a-fA-F0-9]{8}(-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}"
        />
        <Button type="submit">Open own draft</Button>
      </form>
    </SalesPanel>
  );
}
export function SalesCustomerPage({
  client,
  companyId,
}: {
  client: SalesClient;
  companyId: string;
}) {
  const read = useCallback(
      (s: AbortSignal) => client.company(companyId, s),
      [client, companyId],
    ),
    { state, reload } = useRemote(read);
  return (
    <Page
      title={
        state.data?.tradeName || state.data?.legalName || "Assigned customer"
      }
      eyebrow="Assigned customer"
      description="Account overview, contacts and assisted ordering."
      actions={
        <>
          <Link className="button button-secondary back-link" to="/customers">
            Back to assigned customers
          </Link>
          {state.data && (
            <Link
              className="button button-primary"
              to={`/customers/${companyId}/assisted-order`}
            >
              <Icon name="plus" />
              Create order for customer
            </Link>
          )}
          <RefreshButton
            label="Refresh customer"
            unavailable={state.busy}
            onClick={reload}
          />
        </>
      }
    >
      <SalesStatus state={state} reload={reload} />
      {state.data && (
        <>
          <div className="sales-detail-grid">
            <SalesPanel title="Account overview">
              <dl>
                <dt>Legal name</dt>
                <dd>{state.data.legalName}</dd>
                <dt>ERP customer reference</dt>
                <dd>{state.data.erpCustomerReference ?? "Not linked"}</dd>
                <dt>Account status</dt>
                <dd>
                  <Badge tone="success">Active</Badge>
                </dd>
              </dl>
              <Link
                className="button button-secondary"
                to={`/customers/${companyId}/company`}
              >
                Company information
              </Link>
              <Link
                className="button button-secondary"
                to={`/customers/${companyId}/addresses`}
              >
                Delivery locations
              </Link>
            </SalesPanel>
            <SalesContacts client={client} companyId={companyId} />
          </div>
          <SalesOrders client={client} companyId={companyId} />
          <SalesCatalog client={client} companyId={companyId} />
        </>
      )}
    </Page>
  );
}
