import { StaffCancellation } from "../cancellations/CancellationPage";
import { StaffReorder } from "../order-history/StaffReorder";
import { PurchaseOrder } from "../order-drafts/PurchaseOrder";
import { ConfirmationDownload } from "../order-history/HistoryPage";
import { useCallback, useState, useId } from "react";
import { Link, useNavigate } from "react-router";
import { Page } from "../../shell/pages";
import { RecordSummary, Button, Badge, RefreshButton } from "../../shared/ui";
import { useRemote } from "../../shared/remote-ui";
import type { SalesClient, Confirmation } from "./api";
import { SalesStatus, SalesPaging, SalesPanel } from "./shared";

export function ConfirmationStatus({
  confirmation,
}: {
  confirmation: Confirmation | null;
}) {
  return confirmation ? (
    <div className="sales-confirmation">
      <h2>Customer confirmation</h2>
      <Badge
        tone={
          confirmation.status === "REJECTED"
            ? "danger"
            : confirmation.status === "CONFIRMED"
              ? "success"
              : "warning"
        }
      >
        {confirmation.status}
      </Badge>
      <p>Contact user ID: {confirmation.customerUserId}</p>
      {confirmation.decidedAt && (
        <p>
          Decision recorded{" "}
          <time dateTime={confirmation.decidedAt}>
            {new Date(confirmation.decidedAt).toLocaleString("en-AE")}
          </time>
        </p>
      )}
      {confirmation.reason && <p>Rejection reason: {confirmation.reason}</p>}
      <p>
        {confirmation.status === "CONFIRMED"
          ? "Customer confirmed. The confirming customer must review current prices and delivery details before submitting to ERP."
          : confirmation.status === "PENDING"
            ? "Awaiting customer action. This order is locked for editing."
            : "Customer rejected this order. It will not be submitted to ERP."}
      </p>
    </div>
  ) : (
    <p>No assisted-order confirmation is recorded.</p>
  );
}
export function PrivateOrderNotes({
  client,
  companyId,
  orderId,
}: {
  client: SalesClient;
  companyId: string;
  orderId: string;
}) {
  const [offset, setOffset] = useState(0),
    [note, setNote] = useState(""),
    id = useId(),
    read = useCallback(
      (s: AbortSignal) => client.notes(companyId, orderId, offset, s),
      [client, companyId, orderId, offset],
    ),
    { state, model, reload } = useRemote(read);
  return (
    <SalesPanel title="Internal order notes">
      <p>Visible only to authorized Sales Staff and Internal Admin.</p>
      <SalesStatus state={state} reload={reload} />
      {state.data && (
        <>
          <ul className="sales-record-list">
            {state.data.items.map((n) => (
              <li key={n.id}>
                <p className="sales-note">{n.note}</p>
                <small>
                  Author {n.authorUserId} ·{" "}
                  <time dateTime={n.createdAt}>
                    {new Date(n.createdAt).toLocaleString("en-AE")}
                  </time>
                </small>
              </li>
            ))}
          </ul>
          {!state.data.items.length && <p>No internal notes yet.</p>}
          <SalesPaging
            offset={offset}
            total={state.data.total}
            busy={state.busy}
            setOffset={setOffset}
          />
          <form
            className="sales-form"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!note.trim()) return;
              const ok = await model.write(async (_, s) => {
                await client.addNote(companyId, orderId, note, s);
                return client.notes(companyId, orderId, offset, s);
              });
              if (ok) setNote("");
            }}
          >
            <label htmlFor={id}>Internal note</label>
            <textarea
              id={id}
              value={note}
              maxLength={4000}
              required
              rows={4}
              disabled={state.busy || state.needsReload}
              onChange={(e) => setNote(e.target.value)}
            />
            <Button
              type="submit"
              unavailable={state.busy || state.needsReload || !note.trim()}
            >
              Save internal note
            </Button>
          </form>
        </>
      )}
    </SalesPanel>
  );
}
export function SalesOrderPage({
  client,
  companyId,
  orderId,
}: {
  client: SalesClient;
  companyId: string;
  orderId: string;
}) {
  const read = useCallback(
      (s: AbortSignal) => client.order(companyId, orderId, s),
      [client, companyId, orderId],
    ),
    { state, reload } = useRemote(read);
  return (
    <Page
      title="Customer order"
      eyebrow="Sales assisted ordering"
      description="Recorded business and customer decision states."
      actions={
        <>
          <Link
            className="button button-secondary back-link"
            to={`/customers/${companyId}`}
          >
            Back to customer
          </Link>
          <RefreshButton
            label="Refresh customer order"
            unavailable={state.busy}
            onClick={reload}
          />
        </>
      }
    >
      <SalesStatus state={state} reload={reload} />

      {state.data && (
        <>
          {state.data.status !== "DRAFT" && (
            <PurchaseOrder key={orderId} company={companyId} id={orderId} />
          )}
          <SalesPanel title="Order overview">
            <RecordSummary
              icon="box"
              title={state.data.orderNumber ?? state.data.id}
              subtitle={new Date(state.data.createdAt).toLocaleString("en-AE")}
            >
              <Badge>{state.data.status.replaceAll("_", " ")}</Badge>
            </RecordSummary>
            <p>
              ERP integration{" "}
              <Badge
                tone={
                  state.data.integrationStatus === "SUCCESS"
                    ? "success"
                    : "neutral"
                }
              >
                {state.data.integrationStatus.replaceAll("_", " ")}
              </Badge>
            </p>
            <StaffReorder
              key={orderId}
              companyId={companyId}
              id={orderId}
              status={state.data.status}
            />
            {state.data.status !== "PENDING_CUSTOMER_CONFIRMATION" && (
              <ConfirmationDownload
                id={orderId}
                client={{ find: (id, s) => client.evidence(companyId, id, s) }}
              />
            )}
          </SalesPanel>
          {state.data && (
            <StaffCancellation
              company={companyId}
              order={{
                id: orderId,
                number: state.data.orderNumber ?? orderId,
                status: state.data.status,
              }}
            />
          )}
          <DecisionPanel
            client={client}
            companyId={companyId}
            orderId={orderId}
          />
          <PrivateOrderNotes
            client={client}
            companyId={companyId}
            orderId={orderId}
          />
        </>
      )}
    </Page>
  );
}
export function DecisionPanel({
  client,
  companyId,
  orderId,
}: {
  client: SalesClient;
  companyId: string;
  orderId: string;
}) {
  const read = useCallback(
      async (s: AbortSignal) => ({
        confirmation: await client.confirmation(companyId, orderId, s),
      }),
      [client, companyId, orderId],
    ),
    { state, model, reload } = useRemote(read);
  const navigate = useNavigate();
  return (
    <SalesPanel title="Assisted-order decision">
      <p>Follow up on confirmation requests you sent for this customer.</p>
      <SalesStatus state={state} reload={reload} />

      {state.data && (
        <>
          <ConfirmationStatus confirmation={state.data.confirmation} />
          {state.data.confirmation?.status === "REJECTED" && (
            <Button
              unavailable={state.busy || state.needsReload}
              onClick={async () => {
                const confirmation = state.data?.confirmation;
                if (!confirmation) return;
                let draft = "";
                const ok = await model.write(async (data, s) => {
                  draft = await client.revise(
                    companyId,
                    orderId,
                    confirmation.id,
                    s,
                  );
                  return data;
                });
                if (ok)
                  navigate(
                    client.adminDraft
                      ? "/orders?compose=" + companyId + "&draft=" + draft
                      : "/customers/" +
                          companyId +
                          "/assisted-order?draft=" +
                          draft,
                  );
              }}
            >
              Revise in a new draft
            </Button>
          )}
        </>
      )}
    </SalesPanel>
  );
}
