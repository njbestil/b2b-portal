import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Page } from "../../shell/pages";
import { Badge, TableEmptyRow } from "../../shared/ui";
import { useRemote } from "../../shared/remote-ui";
import type { SalesClient } from "./api";
import { SalesStatus, SalesPaging } from "./shared";
import { SalesCustomersPage } from "./CustomersPage";
export function SalesOrdersPage({ client }: { client: SalesClient }) {
  const [params] = useSearchParams();
  return params.get("create") === "1" ? (
    <SalesCustomersPage client={client} creating />
  ) : (
    <AssignedList client={client} />
  );
}
function AssignedList({ client }: { client: SalesClient }) {
  const [offset, setOffset] = useState(0);
  const read = useCallback(
    (signal: AbortSignal) => client.assignedOrders(offset, signal),
    [client, offset],
  );
  const { state, reload } = useRemote(read);
  return (
    <Page
      title="Orders"
      eyebrow="Sales workspace"
      description="Review assigned customer orders, resume your drafts and follow up on confirmations."
    >
      <Link to="/orders?create=1" className="button button-primary">
        Create order
      </Link>
      <SalesStatus state={state} reload={reload} />
      {state.data && !state.error && !state.busy && (
        <>
          <section className="panel dashboard-orders">
            <div
              className="card-table"
              role="region"
              aria-label="Assigned order list"
              tabIndex={0}
            >
              <table aria-label="Assigned orders">
                <thead>
                  <tr>
                    {["Order", "Customer", "Created", "Status", "Action"].map(
                      (label) => (
                        <th scope="col" key={label}>
                          {label}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {!state.data.items.length && (
                    <TableEmptyRow columns={5}>
                      No assigned orders.
                    </TableEmptyRow>
                  )}
                  {state.data.items.map((o) => (
                    <tr key={o.id}>
                      <th scope="row">{o.orderNumber ?? o.id}</th>
                      <td>{o.companyName}</td>
                      <td>
                        <time dateTime={o.createdAt}>
                          {new Date(o.createdAt).toLocaleDateString("en-GB", {
                            timeZone: "Asia/Dubai",
                          })}
                        </time>
                      </td>
                      <td>
                        <Badge>{o.status.replaceAll("_", " ")}</Badge>
                      </td>
                      <td>
                        <Link
                          className="button button-secondary"
                          to={
                            o.status === "DRAFT"
                              ? `/customers/${o.companyId}/assisted-order?draft=${o.id}`
                              : `/customers/${o.companyId}/orders/${o.id}`
                          }
                        >
                          {o.status === "DRAFT" ? "Resume draft" : "View order"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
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
