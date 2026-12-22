import { TablePagination } from "../../shared/TablePagination";
import { OrderActions, OrderToolbar } from "../order-history/OrderToolbar";
import { emptyFilters, statusNames } from "../order-history/api";
import { Pagination } from "../../shared/Pagination";
import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Page } from "../../shell/pages";
import { Badge, TableEmptyRow } from "../../shared/ui";
import { useRemote } from "../../shared/remote-ui";
import type { SalesClient } from "./api";
import { SalesStatus } from "./shared";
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
  const [pageSize, setPageSize] = useState(5),
    [offset, setOffset] = useState(0),
    [selectedCompany, selectCompany] = useState(""),
    [company, setCompany] = useState(""),
    [companyOffset, pageCompanies] = useState(0),
    [filters, update] = useState(emptyFilters),
    [applied, setApplied] = useState(emptyFilters);
  function change(next: typeof emptyFilters, scope = selectedCompany) {
    setCompany(scope);
    update(next);
    setOffset(0);
    setApplied(next);
  }
  const companies = useRemote(
    useCallback(
      (signal: AbortSignal) => client.companies(companyOffset, signal),
      [client, companyOffset],
    ),
  );
  const read = useCallback(
    (signal: AbortSignal) =>
      client.assignedOrders(offset, signal, applied, company, pageSize),
    [client, offset, applied, company, pageSize],
  );
  const { state, reload } = useRemote(read);
  return (
    <div className="order-workspace">
      <Page
        title="Orders"
        eyebrow="Order management"
        description="Review assigned customer orders, resume your drafts and follow up on confirmations."
        actions={
          <OrderActions
            busy={state.busy}
            reload={() => {
              reload();
              companies.reload();
            }}
          />
        }
      >
        <OrderToolbar
          drafts
          filters={filters}
          update={update}
          change={change}
          activeStatus={applied.status}
          clear={() => {
            selectCompany("");
            pageCompanies(0);
            change(emptyFilters, "");
          }}
          counts={state.data?.counts}
          picker={
            <label className="field">
              <span>Assigned company</span>
              <select
                value={selectedCompany}
                onChange={(e) => selectCompany(e.target.value)}
              >
                <option value="">All assigned</option>
                {selectedCompany &&
                  !companies.state.data?.items.some(
                    (c) => c.id === selectedCompany,
                  ) && (
                    <option value={selectedCompany}>Selected company</option>
                  )}
                {companies.state.data?.items.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.legalName}
                  </option>
                ))}
              </select>
            </label>
          }
          directory={
            <>
              {companies.state.error && (
                <SalesStatus
                  state={companies.state}
                  reload={companies.reload}
                />
              )}
              {companies.state.data && companies.state.data.total > 20 && (
                <Pagination
                  label="Assigned company pages"
                  offset={companyOffset}
                  total={companies.state.data.total}
                  onPageChange={pageCompanies}
                  busy={companies.state.busy}
                />
              )}
            </>
          }
        />
        {state.data && !state.busy && !state.error ? (
          <p role="status">
            {state.data.total} matching order{state.data.total === 1 ? "" : "s"}
          </p>
        ) : (
          <SalesStatus state={state} reload={reload} />
        )}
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
                          <Badge>{statusNames[o.status] ?? "Draft"}</Badge>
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
                            {o.status === "DRAFT"
                              ? "Resume draft"
                              : "View order"}
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                label="Assigned order pages"
                pageSize={pageSize}
                onPageSize={(n) => {
                  setOffset(0);
                  setPageSize(n);
                }}
                offset={offset}
                total={state.data.total}
                busy={state.busy}
                onPageChange={setOffset}
              />
            </section>
          </>
        )}
      </Page>
    </div>
  );
}
