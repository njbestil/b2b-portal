import { useLocalRows } from "../../shared/TablePagination";
import {
  DeliveryFields,
  RequestSummary,
  type RequestChoice,
} from "./DeliveryRequest";
import { useState, useRef } from "react";
import { Link } from "react-router";
import { Button } from "../../shared/ui";
import { Page } from "../../shell/pages";
import { RemoteError, remoteMessage } from "../../shared/remote";
import {
  quoteDetails,
  type SubmissionQuote,
} from "../customer-confirmations/api";
import "./checkout.css";
import type { Basket, DraftClient } from "./api";
type Review = Omit<SubmissionQuote, "confirmationId"> & {
  priceChanged: boolean;
};
export function checkoutReview(
  data: Record<string, unknown>,
  basket: Basket,
): Review {
  if (
    data.version !== basket.draft.version ||
    typeof data.priceChanged !== "boolean" ||
    typeof data.token !== "string" ||
    !/^direct-[a-f0-9]{64}$/.test(data.token)
  )
    throw new RemoteError("unavailable");
  const quote = quoteDetails(data);
  if (
    quote.items.length !== basket.items.length ||
    quote.items.some(
      (line) =>
        !basket.items.some(
          (i) => i.id === line.itemId && i.quantity === line.quantity,
        ),
    )
  )
    throw new RemoteError("unavailable");
  return { ...quote, priceChanged: data.priceChanged };
}
export function Checkout({
  onSent,
  client,
  basket,
  onBack,
  adminCompany,
}: {
  client: Pick<DraftClient, "review" | "place">;
  basket: Basket;
  onSent?: () => void;
  onBack: () => void;
  adminCompany?: string;
}) {
  const [choice, setChoice] = useState<RequestChoice>(),
    [quote, setQuote] = useState<Review | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [sent, setSent] = useState(false),
    [uncertain, setUncertain] = useState(false);
  const lock = useRef(false);
  const id = basket.draft.id;
  async function run(submit: boolean) {
    if (lock.current || sent) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (submit && quote) {
        if (
          adminCompany &&
          !uncertain &&
          !window.confirm(
            "Submit this order directly on behalf of the company at the reviewed ERP prices?",
          )
        )
          return;
        await client.place(basket, quote.token, quote.delivery.request);
        setSent(true);
        onSent?.();
      } else {
        setQuote(null);
        setQuote(checkoutReview(await client.review(basket, choice), basket));
      }
    } catch (e) {
      const err = e instanceof RemoteError ? e : new RemoteError("unavailable");
      if (submit && err.code === "unavailable") {
        setUncertain(true);
        setError(
          "Submission could not be confirmed. Check company orders or retry the same request.",
        );
      } else {
        setQuote(null);
        setUncertain(false);
        setError(
          err.code === "conflict"
            ? "Prices, delivery, availability or the draft may have changed. Check the saved draft and review current details again."
            : remoteMessage(err),
        );
      }
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <Page
      title={sent ? "Order submitted" : "Review order"}
      eyebrow="Checkout"
      description={
        sent
          ? "Your order was submitted for processing. Track its status for ERP confirmation."
          : "Confirm quantities, current prices and delivery before placing your order."
      }
      actions={
        sent ? (
          <Link
            className="button button-primary"
            to={
              adminCompany
                ? "/orders?companyId=" + adminCompany + "&orderId=" + id
                : "/orders/history/" + id
            }
          >
            Track order
          </Link>
        ) : (
          <Button variant="secondary" unavailable={busy} onClick={onBack}>
            ← Back to draft
          </Button>
        )
      }
    >
      <section className="panel draft-panel">
        {sent ? (
          <>
            <h2>Submission receipt</h2>
            <p>
              Order reference <strong>{id}</strong>
            </p>
          </>
        ) : (
          <>
            <p role="status">{busy ? "Checking order…" : ""}</p>
            <div role="alert">{error}</div>
            <DeliveryFields
              disabled={busy || uncertain}
              value={choice}
              change={(v) => {
                setChoice(v);
                setQuote(null);
              }}
            />
            {!quote && (
              <Button unavailable={busy} onClick={() => void run(false)}>
                Get current prices and delivery
              </Button>
            )}
          </>
        )}
        {quote && (
          <>
            <ReviewDetails quote={quote} />
            {!sent && (
              <>
                <p>
                  Placing this order accepts these prices and delivery details.
                  Availability will be checked again.
                </p>
                <Button unavailable={busy} onClick={() => void run(true)}>
                  {uncertain
                    ? "Retry same submission"
                    : "Accept prices and place order"}
                </Button>
              </>
            )}
          </>
        )}
        <p>
          <Link
            to={
              adminCompany
                ? "/orders?companyId=" + adminCompany
                : "/orders/history"
            }
          >
            View company orders
          </Link>
        </p>
      </section>
    </Page>
  );
}

export function ReviewDetails({ quote }: { quote: Review }) {
  const local = useLocalRows(quote.items.length, "item");
  return (
    <>
      {quote.priceChanged && (
        <p role="status">
          Prices have changed since your last review. Check the amounts below.
        </p>
      )}
      <div className="table-directory">
        <div
          className="checkout-lines"
          tabIndex={0}
          role="region"
          aria-label="Order items"
        >
          <table>
            <caption>Order items</caption>
            <thead>
              <tr>
                <th scope="col">Product</th>
                <th scope="col">Quantity</th>
                <th scope="col">Unit price</th>
                <th scope="col">Amount</th>
              </tr>
            </thead>
            <tbody>
              {local.rows(quote.items).map((i) => (
                <tr key={i.itemId}>
                  <th scope="row">{i.name}</th>
                  <td>
                    {i.quantity} {i.sellingUom}
                  </td>
                  <td>
                    {i.currency} {i.unitPrice}
                  </td>
                  <td>
                    {i.currency} {i.lineTotal}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3}>
                  Order total
                </th>
                <td>
                  <strong>
                    {quote.currency} {quote.total}
                  </strong>
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        {local.footer}
      </div>
      <section className="checkout-delivery">
        <h2>Deliver to {quote.delivery.label}</h2>
        <p>{quote.delivery.line1}</p>
        <RequestSummary request={quote.delivery.request} />
        {quote.delivery.contactName && <p>{quote.delivery.contactName}</p>}
        {quote.delivery.contactPhone && <p>{quote.delivery.contactPhone}</p>}
      </section>
    </>
  );
}
