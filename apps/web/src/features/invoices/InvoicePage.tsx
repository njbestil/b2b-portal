import { TablePagination } from "../../shared/TablePagination";
import { Drawer } from "../../shared/Drawer";

import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Page } from "../../shell/pages";
import {
  Badge,
  Button,
  TableEmptyRow,
  RefreshButton,
  RecordSummary,
} from "../../shared/ui";
import { RemoteError, RemoteModel, remoteMessage } from "../../shared/remote";
import { useAuth } from "../authentication/AuthContext";
import { InvoiceClient, type Invoice, type InvoiceAdapter } from "./api";
import "./invoices.css";
const date = (value: string) => (
  <time dateTime={value}>{new Date(value).toLocaleDateString("en-AE")}</time>
);
export function InvoiceDetails({ invoice }: { invoice: Invoice }) {
  return (
    <>
      <RecordSummary icon="file" title={`Invoice ${invoice.invoiceNumber}`}>
        <Badge tone="info">Available</Badge>
      </RecordSummary>
      <dl className="invoice-details">
        <dt>Order reference</dt>
        <dd>{invoice.orderId}</dd>
        <dt>Issued</dt>
        <dd>{date(invoice.issuedAt)}</dd>
        <dt>Last updated</dt>
        <dd>{date(invoice.syncedAt)}</dd>
        <dt>Amount</dt>
        <dd>
          {invoice.currency} {invoice.amount}
        </dd>
      </dl>
      <p>
        Mock document · Synthetic demonstration only. No financial authority.
      </p>
    </>
  );
}
function Detail({ id, adapter }: { id: string; adapter: InvoiceAdapter }) {
  const model = useMemo(() => new RemoteModel<Invoice>(), []),
    state = useSyncExternalStore(
      model.subscribe,
      model.snapshot,
      model.snapshot,
    );
  const controller = useRef<AbortController | null>(null),
    [download, setDownload] = useState(""),
    [downloading, setDownloading] = useState(false),
    [reload, setReload] = useState(0);
  useEffect(() => {
    void model.load((s) => adapter.find(id, s));
    return () => {
      model.cancel();
      controller.current?.abort();
    };
  }, [id, adapter, model, reload]);
  async function save() {
    if (downloading) return;
    const current = new AbortController();
    controller.current?.abort();
    controller.current = current;
    setDownloading(true);
    setDownload("");
    try {
      const result = await adapter.download(id, current.signal);
      if (current.signal.aborted) return;
      const url = URL.createObjectURL(
        new Blob([result.text], { type: "text/plain;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = result.filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDownload("Download ready. Check your browser downloads.");
    } catch (error) {
      if (!current.signal.aborted)
        setDownload(
          remoteMessage(
            error instanceof RemoteError
              ? error
              : new RemoteError("unavailable"),
          ),
        );
    } finally {
      if (!current.signal.aborted) setDownloading(false);
    }
  }
  return (
    <section className="panel invoice-detail" aria-label="Selected invoice">
      <p role="status">{state.busy ? "Loading invoice…" : ""}</p>
      <div role="alert">{state.error ? remoteMessage(state.error) : ""}</div>
      {state.data && !state.busy && !state.error && (
        <>
          <InvoiceDetails invoice={state.data} />
          <Button
            unavailable={!state.data.documentAvailable || downloading}
            onClick={() => void save()}
          >
            {downloading
              ? "Preparing download…"
              : "Download mock document (.txt)"}
          </Button>
          {!state.data.documentAvailable && <p>Document unavailable.</p>}
        </>
      )}
      <p role="status">{download}</p>
      {(state.error || state.needsReload) && (
        <Button
          variant="secondary"
          unavailable={state.busy || downloading}
          onClick={() => setReload((n) => n + 1)}
        >
          Reload details
        </Button>
      )}
    </section>
  );
}
export function InvoicePage({ adapter }: { adapter: InvoiceAdapter }) {
  const tableCaptionId = useId();
  const [pageSize, setPageSize] = useState(5),
    [offset, setOffset] = useState(0),
    [selected, setSelected] = useState<string | null>(null),
    [reload, setReload] = useState(0),
    model = useMemo(
      () => new RemoteModel<{ items: Invoice[]; total: number }>(),
      [],
    ),
    state = useSyncExternalStore(
      model.subscribe,
      model.snapshot,
      model.snapshot,
    );
  useEffect(() => {
    void model.load((s) => adapter.list(offset, s));
    return () => model.cancel();
  }, [adapter, model, offset, reload]);
  const current = selected;
  return (
    <Page
      title="Invoices"
      eyebrow="Your account"
      description="View your company’s issued invoices and download mock documents."
      actions={
        <div className="page-header-actions">
          <RefreshButton
            variant="secondary"
            unavailable={state.busy}
            onClick={() => setReload((n) => n + 1)}
            label="Refresh invoices"
          />
        </div>
      }
    >
      <div className="panel-head">
        <Badge tone="neutral">Read only · ERP</Badge>
      </div>
      <p role="status">
        {state.busy
          ? "Loading invoices…"
          : state.data
            ? `${state.data.total} invoices available.`
            : ""}
      </p>
      <div role="alert">{state.error ? remoteMessage(state.error) : ""}</div>
      {state.data && !state.busy && !state.error && (
        <>
          <section
            className="panel invoice-list table-directory"
            aria-label="Company invoices"
          >
            <div
              className="invoice-table card-table"
              role="region"
              aria-labelledby={tableCaptionId}
              tabIndex={0}
            >
              <table>
                <caption id={tableCaptionId}>Issued invoices</caption>
                <thead>
                  <tr>
                    <th scope="col">Invoice</th>
                    <th scope="col">Order reference</th>
                    <th scope="col">Date</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {!state.data.items.length && (
                    <TableEmptyRow columns={6}>
                      No invoices on this page.
                    </TableEmptyRow>
                  )}
                  {state.data.items.slice(0, pageSize).map((v) => (
                    <tr key={v.id}>
                      <th scope="row">{v.invoiceNumber}</th>
                      <td>{v.orderId}</td>
                      <td>{date(v.issuedAt)}</td>
                      <td>
                        {v.currency} {v.amount}
                      </td>
                      <td>
                        <Badge tone="info">Available</Badge>
                      </td>
                      <td>
                        <button
                          className="button button-secondary"
                          aria-haspopup="dialog"
                          onClick={() => setSelected(v.id)}
                        >
                          View {v.invoiceNumber}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <TablePagination
              noun="invoice"
              plural="invoices"
              pageSize={pageSize}
              onPageSize={(n) => {
                setOffset(0);
                setPageSize(n);
              }}
              offset={offset}
              total={state.data.total}
              busy={state.busy}
              onPageChange={setOffset}
              label="Invoice pages"
            />
          </section>
        </>
      )}
      {current && (
        <Drawer title="Invoice details" onClose={() => setSelected(null)}>
          <Detail key={current} id={current} adapter={adapter} />
        </Drawer>
      )}
    </Page>
  );
}
function Connected() {
  const { client, user } = useAuth();
  const adapter = useMemo(
    () => new InvoiceClient(client, user!),
    [client, user],
  );
  return <InvoicePage adapter={adapter} />;
}
export function InvoiceEntry() {
  const { user } = useAuth();
  if (
    !user ||
    user.mustChangePassword ||
    !user.companyId ||
    !["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(user.role)
  )
    return (
      <Page
        title="Invoices"
        description="Sign in with a normal customer account to view company invoices."
      >
        <p>Invoice data is unavailable in this workspace.</p>
      </Page>
    );
  return <Connected key={`${user.id}:${user.companyId}`} />;
}
