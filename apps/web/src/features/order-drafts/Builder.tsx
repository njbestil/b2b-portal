import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router";
import type { SessionUser, SessionClient } from "../authentication/session";
import { entityId, RemoteError } from "../../shared/remote";
import { Icon } from "../../shared/Icon";
import { SalesClient } from "../sales-workspace/api";
import { DraftClient, type Basket } from "./api";
import "./builder.css";
const event = "portal-cart-change";
const key = (owner: string) => "portal.cart.v1." + owner;
type Cart = { company: string; id: string };
export function activeCart(user: SessionUser): Cart | null {
  try {
    const v = JSON.parse(localStorage.getItem(key(user.id)) ?? "null");
    if (
      !v ||
      !entityId(v.company) ||
      !entityId(v.id) ||
      v.role !== user.role ||
      (user.companyId && v.company !== user.companyId)
    )
      return null;
    return { company: v.company, id: v.id };
  } catch {
    return null;
  }
}
export function saveCart(user: SessionUser, b: Basket) {
  if (
    b.draft.createdByUserId !== user.id ||
    (user.companyId && user.companyId !== b.draft.companyId)
  )
    return;
  try {
    localStorage.setItem(
      key(user.id),
      JSON.stringify({
        role: user.role,
        id: b.draft.id,
        company: b.draft.companyId,
      }),
    );
    window.dispatchEvent(new CustomEvent(event, { detail: b }));
  } catch {
    /* Draft remains saved on the server. */
  }
}
export function clearCart(user: SessionUser, id: string) {
  if (activeCart(user)?.id !== id) return;
  try {
    localStorage.removeItem(key(user.id));
    window.dispatchEvent(new Event(event));
  } catch {
    /* Storage unavailable. */
  }
}
export function cartPath(role: string, c: Cart) {
  const suffix = "draft=" + c.id;
  return role === "INTERNAL_ADMIN"
    ? "/orders?compose=" + c.company + "&" + suffix
    : role === "SALES_STAFF"
      ? "/customers/" + c.company + "/assisted-order?" + suffix
      : "/orders?" + suffix;
}
export function CartLink({
  user,
  client,
}: {
  user: SessionUser;
  client: SessionClient;
}) {
  const [cart, set] = useState<{ path: string; count: number } | null>(null);
  const location = useLocation();
  useEffect(() => {
    let serial = 0;
    const controller = new AbortController();
    async function reload(e?: Event) {
      const current = ++serial,
        c = activeCart(user);
      if (!c) {
        set(null);
        return;
      }
      try {
        const fresh = e instanceof CustomEvent ? (e.detail as Basket) : null;
        const b =
          fresh?.draft.id === c.id
            ? fresh
            : user.companyId
              ? await new DraftClient(client, user).read(c.id)
              : await new SalesClient(
                  client,
                  user,
                  user.role === "INTERNAL_ADMIN",
                ).basket(c.company, c.id, controller.signal);
        if (
          current === serial &&
          b.draft.createdByUserId === user.id &&
          b.draft.companyId === c.company &&
          b.draft.id === c.id
        )
          set({ path: cartPath(user.role, c), count: b.items.length });
      } catch (e) {
        if (current === serial) {
          if (
            e instanceof RemoteError &&
            ["not-found", "forbidden", "conflict"].includes(e.code)
          )
            clearCart(user, c.id);
          set(null);
        }
      }
    }
    void reload();
    window.addEventListener(event, reload);
    window.addEventListener("storage", reload);
    window.addEventListener("focus", reload);
    return () => {
      serial++;
      controller.abort();
      window.removeEventListener(event, reload);
      window.removeEventListener("storage", reload);
      window.removeEventListener("focus", reload);
    };
  }, [client, user, location.key]);
  return (
    <Link
      to={cart?.path ?? "/orders"}
      className="button button-secondary active-cart"
      aria-label={"Order cart, " + (cart?.count ?? 0) + " items"}
    >
      <Icon name="cart" />
      <span>Order</span>
      <strong>{cart?.count ?? 0}</strong>
    </Link>
  );
}
export function BuilderSteps({
  step,
  basket,
  busy,
  go,
}: {
  step: number;
  basket?: Basket | null;
  busy: boolean;
  go: (n: number) => void;
}) {
  return (
    <nav aria-label="Order steps" className="builder-steps">
      {["Customer", "Products", "Delivery", "Review"].map((label, i) => (
        <button
          key={label}
          type="button"
          aria-current={step === i ? "step" : undefined}
          disabled={
            busy ||
            i === step ||
            (i > 0 && !basket) ||
            (i >= 2 && !basket?.items.length) ||
            (i === 3 && !basket?.draft.deliveryAddressId)
          }
          onClick={() => go(i)}
        >
          <span>{i + 1}</span>
          {label}
        </button>
      ))}
    </nav>
  );
}
