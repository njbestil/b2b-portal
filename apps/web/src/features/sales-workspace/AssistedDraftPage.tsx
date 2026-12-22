import { BuilderSteps, saveCart, clearCart } from "../order-drafts/Builder";
import { PurchaseOrder } from "../order-drafts/PurchaseOrder";
import { useEffect } from "react";
import { Checkout } from "../order-drafts/Checkout";
import { useCallback, useState, useRef, type FormEvent } from "react";
import { Link, useSearchParams, useNavigate } from "react-router";
import { Page } from "../../shell/pages";
import { Button, Field } from "../../shared/ui";
import { useRemote } from "../../shared/remote-ui";
import {
  meetsMinimum,
  quantity,
  type Basket,
  type Item,
} from "../order-drafts/api";
import type { SalesClient, Product, Contact } from "./api";
import { SalesStatus, SalesPanel } from "./shared";
import { SalesCatalog, SalesContacts } from "./CustomerPage";
import { PrivateOrderNotes } from "./OrderPage";
function ProductQuantity({
  product,
  busy,
  save,
}: {
  product: Product;
  busy: boolean;
  save: (q: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(product.minimumOrderQuantity),
    [error, setError] = useState(""),
    ref = useRef<HTMLInputElement>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!meetsMinimum(value, product.minimumOrderQuantity)) {
      setError(
        `Enter at least ${product.minimumOrderQuantity} ${product.sellingUom}, using a positive decimal with up to 6 fractional digits.`,
      );
      ref.current?.focus();
      return;
    }
    setError("");
    await save(value);
  }
  return (
    <form className="sales-form" onSubmit={submit} noValidate>
      <Field
        ref={ref}
        label={`Quantity for ${product.name}`}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        inputMode="decimal"
        aria-invalid={!!error}
        hint={
          error ||
          `Minimum ${product.minimumOrderQuantity} ${product.sellingUom}`
        }
      />
      <Button type="submit" unavailable={busy || !product.price}>
        Add to assisted order
      </Button>
    </form>
  );
}
function DraftLine({
  client,
  companyId,
  item,
  busy,
  update,
  remove,
}: {
  client: SalesClient;
  companyId: string;
  item: Item;
  busy: boolean;
  update: (q: string) => void;
  remove: () => void;
}) {
  const [value, setValue] = useState(item.quantity),
    [error, setError] = useState(""),
    ref = useRef<HTMLInputElement>(null);
  const read = useCallback(
      (s: AbortSignal) => client.product(companyId, item.productId, s),
      [client, companyId, item.productId],
    ),
    { state, reload } = useRemote(read);
  return (
    <li>
      <SalesStatus state={state} reload={reload} />
      <strong>{state.data?.name ?? `Product ${item.productId}`}</strong>
      {state.data && (
        <p>
          {state.data.sku} · {state.data.sellingUom} · Minimum{" "}
          {state.data.minimumOrderQuantity}. Current browsing price:{" "}
          {state.data.price
            ? `${state.data.price.currency} ${state.data.price.amount}`
            : "Unavailable"}
        </p>
      )}
      <form
        className="sales-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!quantity(value)) {
            setError(
              "Enter a positive decimal with up to 6 fractional digits.",
            );
            ref.current?.focus();
            return;
          }
          setError("");
          update(value);
        }}
        noValidate
      >
        <Field
          ref={ref}
          label={`Quantity for item ${item.id}`}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          inputMode="decimal"
          aria-invalid={!!error}
          hint={error}
        />
        <div className="sales-actions">
          <Button type="submit" unavailable={busy}>
            Update quantity
          </Button>
          <Button variant="secondary" unavailable={busy} onClick={remove}>
            Remove item
          </Button>
        </div>
      </form>
    </li>
  );
}
export function AssistedDraftPage({
  client,
  companyId,
}: {
  client: SalesClient;
  companyId: string;
}) {
  const [params, setParams] = useSearchParams(),
    draftId = params.get("draft"),
    navigate = useNavigate(),
    [review, setReview] = useState(false),
    [step, setStep] = useState(1),
    [address, setAddress] = useState(""),
    [source, setSource] = useState(""),
    [poReference, setPO] = useState(""),
    [internalRemarks, setRemarks] = useState(""),
    [contact, setContact] = useState<Contact | null>(null),
    read = useCallback(
      async (s: AbortSignal) => {
        const company = await client.company(companyId, s),
          addresses = await client.addresses(companyId, s),
          draftState = draftId
            ? await client.draftState(companyId, draftId, s)
            : { basket: null, closed: null };
        return { company, addresses, ...draftState };
      },
      [client, companyId, draftId],
    ),
    { state, model, reload } = useRemote(read),
    busy = state.busy || state.needsReload;
  const change = (work: (basket: Basket, s: AbortSignal) => Promise<Basket>) =>
    model.write(async (d, s) => ({ ...d, basket: await work(d.basket!, s) }));
  const saved = state.data?.basket;
  useEffect(() => {
    if (saved) saveCart(client.cartOwner, saved);
  }, [client, saved]);
  const selectedAddress =
    address ||
    state.data?.basket?.draft.deliveryAddressId ||
    state.data?.addresses[0]?.id ||
    "";
  if (review && client.adminDraft && state.data?.basket)
    return (
      <Checkout
        client={client.checkout(companyId)}
        basket={state.data.basket}
        adminCompany={companyId}
        onSent={() => clearCart(client.cartOwner, draftId!)}
        onBack={() => setReview(false)}
      />
    );
  return (
    <Page
      title={client.adminDraft ? "Create order" : "Assisted customer order"}
      eyebrow={
        client.adminDraft ? "Order management" : "Sales assisted ordering"
      }
      description={
        client.adminDraft
          ? "Prepare a saved draft using the selected company’s catalogue and delivery locations."
          : "Prepare the order, add private notes and request customer confirmation."
      }
      actions={
        client.adminDraft ? (
          <Link
            className="button button-secondary back-link"
            to={"/orders?companyId=" + companyId}
          >
            Back to orders
          </Link>
        ) : (
          <Link
            className="button button-secondary back-link"
            to={`/customers/${companyId}`}
          >
            Back to customer
          </Link>
        )
      }
    >
      <SalesStatus state={state} reload={reload} />
      {state.data && !state.data.closed && (
        <BuilderSteps
          step={saved ? step : 0}
          basket={
            saved && selectedAddress !== saved.draft.deliveryAddressId
              ? { ...saved, draft: { ...saved.draft, deliveryAddressId: null } }
              : saved
          }
          busy={busy}
          go={(n) => {
            if (!n) navigate("/orders?create=1");
            else setStep(n);
          }}
        />
      )}
      {saved && (
        <Link className="button button-secondary" to="/orders">
          Save and close
        </Link>
      )}
      {state.data && (
        <>
          <SalesPanel
            title={state.data.company.tradeName || state.data.company.legalName}
          >
            {!client.adminDraft && (
              <p>
                Only the customer can confirm and accept current terms for
                submission. Sales cannot approve or submit this order.
              </p>
            )}
            {state.data.closed ? (
              <>
                <p>
                  This order is {state.data.closed.status.replaceAll("_", " ")}.
                  Draft editing is locked.
                </p>
                <Link
                  to={`/customers/${companyId}/orders/${state.data.closed.id}`}
                >
                  View recorded order and customer decision
                </Link>
              </>
            ) : saved && step !== 2 ? (
              <p>Draft saved · {saved.items.length} items</p>
            ) : (
              <form
                className="sales-form"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!selectedAddress) return;
                  if (!state.data?.basket) {
                    const ok = await model.write(async (d, s) => ({
                      ...d,
                      basket: await client.create(
                        companyId,
                        selectedAddress,
                        s,
                        { source, poReference, internalRemarks },
                      ),
                    }));
                    const created = model.snapshot().data?.basket;
                    if (ok && created)
                      setParams(
                        client.adminDraft
                          ? { compose: companyId, draft: created.draft.id }
                          : { draft: created.draft.id },
                      );
                  } else
                    await change(async (b, s) => ({
                      ...b,
                      draft: await client.address(
                        companyId,
                        b.draft,
                        selectedAddress,
                        s,
                      ),
                    }));
                }}
              >
                {!state.data.basket && (
                  <>
                    <label className="field">
                      Order source
                      <select
                        required
                        disabled={busy}
                        value={source}
                        onChange={(e) => setSource(e.target.value)}
                      >
                        <option value="">Choose a source</option>
                        {Object.entries({
                          PHONE: "Phone",
                          WHATSAPP: "WhatsApp",
                          EMAIL: "Email",
                          WALK_IN: "Walk-in",
                          PURCHASE_ORDER: "Purchase order",
                          INTERNAL: "Internal",
                          OTHER: "Other",
                        }).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      Customer PO reference (optional)
                      <input
                        maxLength={100}
                        disabled={busy}
                        value={poReference}
                        onChange={(e) => setPO(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      Internal remarks{" "}
                      {source === "OTHER" ? "(required)" : "(optional)"}
                      <input
                        disabled={busy}
                        maxLength={1000}
                        required={source === "OTHER"}
                        value={internalRemarks}
                        onChange={(e) => setRemarks(e.target.value)}
                      />
                    </label>
                  </>
                )}
                <label className="field">
                  Delivery location
                  <select
                    value={selectedAddress}
                    disabled={busy}
                    onChange={(e) => setAddress(e.target.value)}
                    required
                  >
                    <option value="">Select an active delivery location</option>
                    {state.data.addresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} · {a.address.line1}
                      </option>
                    ))}
                  </select>
                </label>
                <Button
                  icon={state.data.basket ? undefined : "plus"}
                  type="submit"
                  unavailable={
                    busy ||
                    !selectedAddress ||
                    (!state.data.basket &&
                      (!source ||
                        (source === "OTHER" && !internalRemarks.trim())))
                  }
                >
                  {state.data.basket
                    ? "Save delivery location"
                    : client.adminDraft
                      ? "Create draft"
                      : "Create assisted draft"}
                </Button>
              </form>
            )}
            {!state.data.addresses.length && (
              <p>
                No active delivery locations are available. Ask the customer to
                add one before creating an order.
              </p>
            )}
          </SalesPanel>
          {state.data.basket && (
            <>
              <PurchaseOrder
                key={state.data.basket.draft.id}
                company={companyId}
                id={state.data.basket.draft.id}
                editable
              />
              {step === 2 && (
                <>
                  <Button variant="secondary" onClick={() => setStep(1)}>
                    Back to products
                  </Button>
                  <Button
                    unavailable={
                      busy ||
                      !saved?.draft.deliveryAddressId ||
                      selectedAddress !== saved.draft.deliveryAddressId
                    }
                    onClick={() => setStep(3)}
                  >
                    Continue to review
                  </Button>
                </>
              )}
              {step !== 2 && (
                <SalesPanel title="Draft order items">
                  <p>Draft ID: {state.data.basket.draft.id}</p>
                  <p>
                    Saved delivery location:{" "}
                    {state.data.addresses.find(
                      (a) =>
                        a.id === state.data?.basket?.draft.deliveryAddressId,
                    )?.label ?? "Unavailable — select an active location"}
                  </p>
                  <ul className="sales-record-list">
                    {state.data.basket.items.map((i) => (
                      <DraftLine
                        client={client}
                        companyId={companyId}
                        key={`${i.id}:${i.quantity}`}
                        item={i}
                        busy={busy}
                        update={(q) =>
                          void change((b, s) =>
                            client.item(
                              companyId,
                              b.draft,
                              { kind: "update", id: i.id, quantity: q },
                              s,
                            ),
                          )
                        }
                        remove={() =>
                          void change((b, s) =>
                            client.item(
                              companyId,
                              b.draft,
                              { kind: "remove", id: i.id },
                              s,
                            ),
                          )
                        }
                      />
                    ))}
                  </ul>
                  {!state.data.basket.items.length && (
                    <p>Add customer catalogue products to this draft.</p>
                  )}
                </SalesPanel>
              )}
              {step === 1 && (
                <>
                  <Button
                    unavailable={busy || !saved?.items.length}
                    onClick={() => setStep(2)}
                  >
                    Continue to delivery
                  </Button>
                  <SalesCatalog
                    client={client}
                    companyId={companyId}
                    render={(p) => (
                      <ProductQuantity
                        key={p.id}
                        product={p}
                        busy={
                          busy ||
                          state.data!.basket!.items.some(
                            (i) => i.productId === p.id,
                          )
                        }
                        save={(q) =>
                          change((b, s) =>
                            client.item(
                              companyId,
                              b.draft,
                              { kind: "add", productId: p.id, quantity: q },
                              s,
                            ),
                          )
                        }
                      />
                    )}
                  />
                </>
              )}
              {step === 3 && (
                <Button variant="secondary" onClick={() => setStep(2)}>
                  Back to delivery
                </Button>
              )}
              {client.adminDraft &&
                (!state.data.basket.items.length || step === 3) &&
                (!state.data.basket.items.length ? (
                  <Button
                    variant="danger"
                    unavailable={busy}
                    onClick={async () => {
                      if (!window.confirm("Delete this empty draft?")) return;
                      const ok = await model.write(async (d, s) => {
                        await client.deleteEmpty(companyId, d.basket!.draft, s);
                        return { ...d, basket: null };
                      });
                      if (ok) {
                        clearCart(client.cartOwner, draftId!);
                        navigate("/orders?companyId=" + companyId);
                      }
                    }}
                  >
                    Delete empty draft
                  </Button>
                ) : (
                  <Button
                    unavailable={
                      busy || !state.data.basket.draft.deliveryAddressId
                    }
                    onClick={() => setReview(true)}
                  >
                    Review for direct submission
                  </Button>
                ))}
              <>
                {step === 3 && (
                  <>
                    <SalesContacts
                      client={client}
                      companyId={companyId}
                      select={setContact}
                      busy={busy}
                    />
                    <SalesPanel title="Request customer confirmation">
                      <p>
                        {contact
                          ? `Selected contact: ${contact.displayName}`
                          : "Choose an active customer contact above."}
                      </p>
                      <p>
                        This freezes the saved items and delivery location. The
                        designated contact or a company Customer Admin can
                        confirm or reject. Confirmation alone does not submit to
                        ERP.
                      </p>
                      <Button
                        unavailable={
                          busy ||
                          !contact ||
                          !state.data.basket.items.length ||
                          !state.data.basket.draft.deliveryAddressId
                        }
                        onClick={async () => {
                          const b = state.data?.basket;
                          if (!b || !contact) return;
                          const ok = await model.write(async (d, s) => {
                            await client.requestConfirmation(
                              companyId,
                              b.draft,
                              contact.id,
                              s,
                              `sales-confirmation:${b.draft.id}`,
                            );
                            return d;
                          });
                          if (ok) clearCart(client.cartOwner, b.draft.id);
                          if (ok)
                            navigate(
                              client.adminDraft
                                ? "/orders?companyId=" +
                                    companyId +
                                    "&orderId=" +
                                    b.draft.id
                                : `/customers/${companyId}/orders/${b.draft.id}`,
                              {
                                replace: true,
                              },
                            );
                        }}
                      >
                        Request customer confirmation
                      </Button>
                    </SalesPanel>
                  </>
                )}
                {!client.adminDraft && (
                  <PrivateOrderNotes
                    client={client}
                    companyId={companyId}
                    orderId={state.data.basket.draft.id}
                  />
                )}
              </>
            </>
          )}
        </>
      )}
    </Page>
  );
}
