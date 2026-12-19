import { useMemo } from "react";
import { SalesOrdersPage } from "./SalesOrdersPage";
import { useParams } from "react-router";
import { useAuth } from "../authentication/AuthContext";
import { Page } from "../../shell/pages";
import { entityId } from "../../shared/remote";
import { SalesClient } from "./api";
import { SalesCustomersPage } from "./CustomersPage";
import { SalesCustomerPage } from "./CustomerPage";
import { AssistedDraftPage } from "./AssistedDraftPage";
import { SalesOrderPage } from "./OrderPage";
import "./sales.css";
export function SalesEntry({
  view = "customers",
}: {
  view?: "orders" | "customers" | "customer" | "draft" | "order";
}) {
  const { user, client } = useAuth(),
    { salesCompanyId, salesOrderId } = useParams(),
    adapter = useMemo(
      () => (user ? new SalesClient(client, user) : null),
      [client, user],
    );
  if (
    !user ||
    user.mustChangePassword ||
    user.role !== "SALES_STAFF" ||
    user.companyId !== null ||
    !adapter
  )
    return (
      <Page
        title="Sales workspace"
        description="Sign in with a normal Sales Staff account."
      >
        <p>Assigned-customer information is unavailable in this workspace.</p>
      </Page>
    );
  if (view === "orders")
    return <SalesOrdersPage key={user.id} client={adapter} />;
  if (
    view !== "customers" &&
    (!entityId(salesCompanyId) || (view === "order" && !entityId(salesOrderId)))
  )
    return (
      <Page
        title="Customer unavailable"
        description="Check the selected customer and order address."
      >
        <p>Return to assigned customers to choose an authorized record.</p>
      </Page>
    );
  const cid = salesCompanyId?.toLowerCase() ?? "",
    oid = salesOrderId?.toLowerCase() ?? "";
  return view === "customers" ? (
    <SalesCustomersPage key={user.id} client={adapter} />
  ) : view === "customer" ? (
    <SalesCustomerPage
      key={`${user.id}:${cid}`}
      client={adapter}
      companyId={cid}
    />
  ) : view === "draft" ? (
    <AssistedDraftPage
      key={`${user.id}:${cid}`}
      client={adapter}
      companyId={cid}
    />
  ) : (
    <SalesOrderPage
      key={`${user.id}:${cid}:${oid}`}
      client={adapter}
      companyId={cid}
      orderId={oid}
    />
  );
}
