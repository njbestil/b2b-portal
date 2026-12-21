import { useCallback, useState } from "react";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import { Icon } from "../../shared/Icon";
import { Badge, RefreshButton } from "../../shared/ui";
import { useRemote } from "../../shared/remote-ui";
import type { SalesClient } from "./api";
import { SalesStatus, SalesPaging } from "./shared";
export function SalesCustomersPage({
  client,
  creating = false,
}: {
  client: SalesClient;
  creating?: boolean;
}) {
  const [offset, setOffset] = useState(0),
    read = useCallback(
      (s: AbortSignal) => client.companies(offset, s),
      [client, offset],
    ),
    { state, reload } = useRemote(read);
  return (
    <Page
      title={creating ? "Choose a customer" : "Assigned customers"}
      eyebrow="Your portfolio"
      description="You can access only customers currently assigned to you."
      actions={
        <>
          {creating && (
            <Link className="button button-secondary back-link" to="/orders">
              Back to orders
            </Link>
          )}
          <RefreshButton
            label="Refresh assigned customers"
            unavailable={state.busy}
            onClick={reload}
          />
        </>
      }
    >
      <SalesStatus state={state} reload={reload} />
      {state.data && (
        <>
          <div className="sales-customer-grid">
            {state.data.items.map((c) => (
              <article className="panel sales-customer-card" key={c.id}>
                <div className="sales-card-top">
                  <span className="avatar">
                    {c.tradeName.slice(0, 2).toUpperCase() ||
                      c.legalName.slice(0, 2).toUpperCase()}
                  </span>
                  <Badge tone="success">Active</Badge>
                </div>
                <h2>{c.tradeName || c.legalName}</h2>
                <p>{c.legalName}</p>
                <p>ERP reference: {c.erpCustomerReference ?? "Not linked"}</p>
                <Link
                  className="button button-secondary"
                  to={
                    creating
                      ? `/customers/${c.id}/assisted-order`
                      : `/customers/${c.id}`
                  }
                >
                  {creating && <Icon name="plus" />}
                  {creating ? "Create order" : "View customer"}
                </Link>
              </article>
            ))}
          </div>
          {!state.data.items.length && (
            <p className="panel empty-state">
              No active customers are assigned to this account.
            </p>
          )}
          <SalesPaging
            offset={offset}
            total={state.data.total}
            busy={state.busy}
            setOffset={setOffset}
          />
        </>
      )}
    </Page>
  );
}
