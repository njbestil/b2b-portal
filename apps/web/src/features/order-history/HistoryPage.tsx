import { canReorder } from "./reorder-notices";
import { PurchaseOrder } from "../order-drafts/PurchaseOrder";
import { RecordSummary } from "../../shared/ui";
import { RequestSummary } from "../order-drafts/DeliveryRequest";
import { Pagination } from "../../shared/Pagination";
import { Drawer } from "../../shared/Drawer";
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import { Link, useParams } from "react-router";
import { useAuth } from "../authentication/AuthContext";
import { Page } from "../../shell/pages";
import {
  Badge,
  Button,
  Field,
  RefreshButton,
  TableEmptyRow,
} from "../../shared/ui";
import { RemoteModel, remoteMessage } from "../../shared/remote";
import {
  HistoryClient,
  emptyFilters,
  historyQuery,
  historyStatuses,
  statusNames,
  type HistoryDetail,
} from "./api";
import "./history.css";
const date = (value: string) => new Date(value).toLocaleString("en-AE");
export function OrderTimeline({ order }: { order: HistoryDetail }) {
  return (
    <section
      className="history-timeline"
      aria-labelledby="history-timeline-title"
    >
      <h3 id="history-timeline-title">Order status</h3>
      <ol>
        <li>
          <strong>Created</strong>
          <time dateTime={order.createdAt}>{date(order.createdAt)}</time>
        </li>
        {order.snapshot && (
          <li aria-current={order.status === "SUBMITTED" ? "step" : undefined}>
            <strong>Submitted</strong>
            <time dateTime={order.snapshot.submittedAt}>
              {date(order.snapshot.submittedAt)}
            </time>
          </li>
        )}
        {(!order.snapshot || order.status !== "SUBMITTED") && (
          <li aria-current="step">
            <strong>{statusNames[order.status]}</strong>
            <small>No time recorded for this update.</small>
          </li>
        )}
      </ol>
      <p>
        Only recorded dates are shown. Other transition times and delivery
        estimates are unavailable.
      </p>
    </section>
  );
}
export function OrderHistoryDetails({ order }: { order: HistoryDetail }) {
  const s = order.snapshot;
  const itemsCaptionId = useId();
  return (
    <>
      <RecordSummary
        icon="box"
        title={order.number}
        subtitle={"Created " + date(order.createdAt)}
      >
        <Badge tone={order.state.tone}>{statusNames[order.status]}</Badge>
      </RecordSummary>
      <div className="history-notice">
        <strong>{order.state.title}</strong>
        <p>{order.state.message}</p>
      </div>
      {order.source && (
        <p>
          Order source <strong>{order.source}</strong>
        </p>
      )}
      <OrderTimeline order={order} />
      {s ? (
        <>
          <dl className="history-meta">
            <div>
              <dt>Submitted by</dt>
              <dd>{s.submittedBy}</dd>
            </div>
            <div>
              <dt>Delivery</dt>
              <dd>
                {s.delivery.label}
                <br />
                {s.delivery.line1}
                <RequestSummary request={s.delivery.request} />
                {s.delivery.contactName && (
                  <>
                    <br />
                    {s.delivery.contactName}
                  </>
                )}
                {s.delivery.contactPhone && (
                  <>
                    <br />
                    {s.delivery.contactPhone}
                  </>
                )}
              </dd>
            </div>
          </dl>
          <div
            className="history-table card-table"
            role="region"
            aria-labelledby={itemsCaptionId}
            tabIndex={0}
          >
            <table>
              <caption id={itemsCaptionId}>Items at submission</caption>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Quantity / UOM</th>
                  <th scope="col">MOQ</th>
                  <th scope="col">Unit price</th>
                  <th scope="col">Line total</th>
                </tr>
              </thead>
              <tbody>
                {!s.items.length && (
                  <TableEmptyRow columns={5}>
                    No items were recorded at submission.
                  </TableEmptyRow>
                )}
                {s.items.map((i) => (
                  <tr key={i.id}>
                    <th scope="row">
                      {i.name}
                      <small>{i.sku}</small>
                    </th>
                    <td>
                      {i.quantity} {i.uom}
                    </td>
                    <td>
                      {i.moq} {i.uom}
                    </td>
                    <td>
                      {s.currency} {i.unitPrice}
                    </td>
                    <td>
                      {s.currency} {i.lineTotal}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="history-total">
            Order total{" "}
            <strong>
              {s.currency} {s.total}
            </strong>
          </p>
        </>
      ) : (
        <p>
          Submitted item and delivery details are unavailable for this order.
        </p>
      )}
    </>
  );
}
export function ConfirmationDownload({
  client,
  id,
}: {
  client: Pick<HistoryClient, "find">;
  id: string;
}) {
  const [busy, setBusy] = useState(false),
    [failed, setFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      pending.current?.abort();
      pending.current = null;
    },
    [client, id],
  );
  async function download() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const { confirmationPdf } = await import("./confirmation-pdf");
      const bytes = await confirmationPdf(client, id, controller.signal);
      controller.signal.throwIfAborted();
      const link = document.createElement("a");
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(bytes)], { type: "application/pdf" }),
      );
      try {
        link.href = url;
        link.download = "order-confirmation-" + id + ".pdf";
        link.click();
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }
  return (
    <>
      <Button
        variant="secondary"
        unavailable={busy}
        onClick={() => void download()}
      >
        {busy ? "Preparing PDF…" : "Download order confirmation (PDF)"}
      </Button>
      {failed && (
        <p role="alert">
          Confirmation unavailable. Check access and whether the order has saved
          submission details.
        </p>
      )}
    </>
  );
}
function Detail({ client, id }: { client: HistoryClient; id: string }) {
  const model = useMemo(
      () => new RemoteModel<{ order: HistoryDetail; draftId?: string }>(),
      [],
    ),
    state = useSyncExternalStore(
      model.subscribe,
      model.snapshot,
      model.snapshot,
    ),
    [notices, setNotices] = useState<string[]>([]),
    [reordered, setReordered] = useState(""),
    [uncertain, setUncertain] = useState(false);
  useEffect(() => {
    void model.load((s) => client.find(id, s));
    return () => model.cancel();
  }, [client, id, model]);
  async function reorder() {
    if (
      await model.write(async (data, signal) => ({
        ...data,
        draftId: await client.reorder(id, signal, setNotices),
      }))
    ) {
      setReordered(model.snapshot().data!.draftId!);
    } else if (model.snapshot().needsReload) setUncertain(true);
  }
  return (
    <article className="panel history-detail">
      <p role="status">{state.busy ? "Loading or updating order…" : ""}</p>
      <div role="alert">
        {state.error ? remoteMessage(state.error, uncertain) : ""}
      </div>
      <div className="history-actions">
        {state.data?.order.snapshot && !state.busy && !state.error && (
          <ConfirmationDownload key={id} client={client} id={id} />
        )}
        {(state.error || state.needsReload) && (
          <Button
            variant="secondary"
            unavailable={state.busy}
            onClick={() => void model.load((s) => client.find(id, s))}
          >
            Reload details
          </Button>
        )}
        <Link to="/orders/cancellations">Manage cancellations</Link>
        {state.data?.order.status === "PENDING_CUSTOMER_CONFIRMATION" && (
          <Link to={`/orders/confirmations/${id}`}>
            Review customer confirmation
          </Link>
        )}
        {reordered ? (
          <div role="status">
            {notices.map((n) => (
              <p key={n}>{n}</p>
            ))}
            <Link
              className="button button-primary"
              to={"/orders?draft=" + reordered}
            >
              Open new draft
            </Link>
          </div>
        ) : uncertain ? (
          <Link className="button button-secondary" to="/orders">
            Check your drafts before another reorder
          </Link>
        ) : (
          state.data?.order.snapshot &&
          canReorder(state.data.order.status) && (
            <Button
              variant="secondary"
              unavailable={state.busy || state.needsReload}
              onClick={() => void reorder()}
            >
              Reorder as new draft
            </Button>
          )
        )}
      </div>
      {state.data && <PurchaseOrder key={id} id={id} />}
      {state.data && <OrderHistoryDetails order={state.data.order} />}
      {state.data?.order.snapshot && canReorder(state.data.order.status) && (
        <p className="history-reorder-note">
          Reorders create a new draft. Review current prices, availability, MOQ
          and account eligibility before submission.
        </p>
      )}
    </article>
  );
}
function Connected() {
  const { client: session, user } = useAuth(),
    client = useMemo(() => new HistoryClient(session, user!), [session, user]),
    model = useMemo(
      () => new RemoteModel<Awaited<ReturnType<HistoryClient["list"]>>>(),
      [],
    ),
    state = useSyncExternalStore(
      model.subscribe,
      model.snapshot,
      model.snapshot,
    ),
    [fields, setFields] = useState({ ...emptyFilters }),
    [query, setQuery] = useState({
      filters: { ...emptyFilters },
      offset: 0,
      revision: 0,
    }),
    [selected, setSelected] = useState(""),
    [invalid, setInvalid] = useState(""),
    error = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void model.load((s) => client.list(query.filters, query.offset, s));
    return () => model.cancel();
  }, [client, model, query]);
  function apply(e: FormEvent) {
    e.preventDefault();
    try {
      historyQuery(fields, 0);
      setInvalid("");
      setSelected("");
      setQuery((q) => ({
        filters: { ...fields },
        offset: 0,
        revision: q.revision + 1,
      }));
    } catch {
      setInvalid("Check the search text, status and date range.");
      requestAnimationFrame(() => error.current?.focus());
    }
  }
  const current = selected;
  return (
    <Page
      title="Company orders"
      eyebrow="Order management"
      description="Track and review orders across your company."
    >
      <div className="history-actions">
        <Link className="button button-primary" to="/orders?create=1">
          Create order
        </Link>
      </div>
      <form className="history-filters" onSubmit={apply} noValidate>
        <Field
          label="Search by order number"
          value={fields.search}
          maxLength={128}
          onChange={(e) => setFields((f) => ({ ...f, search: e.target.value }))}
        />
        <Field
          label="From (UTC)"
          type="date"
          value={fields.from}
          onChange={(e) => setFields((f) => ({ ...f, from: e.target.value }))}
        />
        <Field
          label="To (UTC)"
          type="date"
          value={fields.to}
          onChange={(e) => setFields((f) => ({ ...f, to: e.target.value }))}
        />
        <label className="field">
          Order status
          <select
            value={fields.status}
            onChange={(e) =>
              setFields((f) => ({ ...f, status: e.target.value }))
            }
          >
            <option value="all">All statuses</option>
            {historyStatuses.map((s) => (
              <option key={s} value={s}>
                {statusNames[s]}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit">Apply filters</Button>
      </form>
      <div tabIndex={-1} ref={error}>
        {invalid && <p>{invalid}</p>}
      </div>
      <p role="status">
        {state.busy
          ? "Loading company history…"
          : state.data
            ? state.data.total + " orders match these filters."
            : ""}
      </p>
      <div role="alert">{state.error ? remoteMessage(state.error) : ""}</div>
      <RefreshButton
        variant="secondary"
        unavailable={state.busy}
        onClick={() => setQuery((q) => ({ ...q, revision: q.revision + 1 }))}
        label="Refresh history"
      />
      {!state.busy && state.data && (
        <>
          <div className="history-layout">
            <section
              className="panel history-list"
              aria-labelledby="history-list-title"
            >
              <h2 id="history-list-title">Orders</h2>
              <div
                className="card-table"
                role="region"
                tabIndex={0}
                aria-label="Company order results"
              >
                <table>
                  <thead>
                    <tr>
                      {["Order", "Created", "Status", "Action"].map((label) => (
                        <th key={label} scope="col">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {!state.data.items.length && (
                      <tr>
                        <td colSpan={4} style={{ textAlign: "center" }}>
                          No orders match on this page.
                        </td>
                      </tr>
                    )}
                    {state.data.items.map((o) => (
                      <tr key={o.id}>
                        <th scope="row">{o.number}</th>
                        <td>{date(o.createdAt)}</td>
                        <td>
                          <Badge tone={o.state.tone}>
                            {statusNames[o.status]}
                          </Badge>
                        </td>
                        <td>
                          <Button
                            variant="secondary"
                            aria-label={"View " + o.number}
                            aria-haspopup="dialog"
                            onClick={() => setSelected(o.id)}
                          >
                            View
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
          <Pagination
            label="Order history pages"
            offset={query.offset}
            total={state.data.total}
            onPageChange={(n) => {
              setSelected("");
              setQuery((q) => ({ ...q, offset: n }));
            }}
          />
        </>
      )}
      {current && (
        <Drawer title="Order details" onClose={() => setSelected("")}>
          <Detail key={current} client={client} id={current} />
        </Drawer>
      )}
    </Page>
  );
}
export function HistoryEntry() {
  const { user } = useAuth();
  const { notificationOrderId } = useParams();
  if (
    !user ||
    user.mustChangePassword ||
    !user.companyId ||
    !["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(user.role)
  )
    return (
      <Page
        title="Company orders"
        description="Sign in with a customer account to view company order history."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return notificationOrderId ? (
    <LinkedRecord
      key={user.id + ":" + notificationOrderId}
      id={notificationOrderId}
    />
  ) : (
    <Connected key={user.id + ":" + user.companyId} />
  );
}
function LinkedRecord({ id }: { id: string }) {
  const { user, client } = useAuth(),
    adapter = useMemo(() => new HistoryClient(client, user!), [client, user]);
  return (
    <Page
      title="Order details"
      description="Review the current company order record."
    >
      <Link to="/orders/history">All company orders</Link>
      <Detail client={adapter} id={id} />
    </Page>
  );
}
