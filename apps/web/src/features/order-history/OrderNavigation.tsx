import { Link, useLocation } from "react-router";
import "./order-navigation.css";
const sections = [
  ["/orders", "Company orders"],
  ["/orders?drafts=1", "My drafts"],
  ["/orders/confirmations", "Approvals"],
  ["/orders/processing", "Tracking"],
  ["/orders/cancellations", "Cancellations"],
  ["/invoices", "Invoices"],
] as const;
export function draftRoute(search: string) {
  const q = new URLSearchParams(search);
  return ["draft", "drafts", "product", "create"].some((k) => q.has(k));
}
export function OrderNavigation() {
  const { pathname, search } = useLocation();
  if (!/^\/(orders|invoices)(\/|$)/.test(pathname)) return null;
  const active =
    pathname === "/orders" && draftRoute(search)
      ? "/orders?drafts=1"
      : pathname.startsWith("/orders/history")
        ? "/orders"
        : (sections
            .slice(2)
            .find(
              ([href]) => pathname === href || pathname.startsWith(href + "/"),
            )?.[0] ?? "/orders");
  return (
    <nav aria-label="Customer orders" className="customer-order-links">
      {sections.map(([href, title]) => (
        <Link
          key={href}
          to={href}
          aria-current={active === href ? "page" : undefined}
        >
          {title}
        </Link>
      ))}
    </nav>
  );
}
