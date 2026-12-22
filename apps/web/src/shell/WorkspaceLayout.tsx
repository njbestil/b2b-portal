import {
  ReviewClient,
  type ReviewAdapter,
} from "../features/application-review/api";
import { OrderNavigation } from "../features/order-history/OrderNavigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { Icon } from "../shared/Icon";
import { Badge, Button } from "../shared/ui";
import {
  isRole,
  navigationFor,
  roleProfiles,
  roles,
  type Role,
} from "./navigation";

export function Brand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link className="brand" to="/dashboard" onClick={onNavigate}>
      <span className="brand-mark" aria-hidden="true">
        GP
      </span>
      <span>
        <strong>Gulf Provision</strong>
        <small>Trade portal</small>
      </span>
    </Link>
  );
}

export function CustomersMenu({
  pending,
  onNavigate,
}: {
  pending: number;
  onNavigate?: () => void;
}) {
  const id = useId();
  const [expanded, setExpanded] = useState(true);
  return (
    <li className="customers-menu">
      <button
        type="button"
        aria-controls={id}
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        <Icon name="users" />
        Customers
        <Icon name="chevron" />
      </button>
      <ul id={id} hidden={!expanded}>
        <li>
          <NavLink to="/customers" onClick={onNavigate}>
            Customer directory
          </NavLink>
        </li>
        <li>
          <NavLink to="/customer-applications" onClick={onNavigate}>
            Applications
            {pending > 0 && (
              <span className="application-count">
                {pending}
                <span className="visually-hidden"> pending</span>
              </span>
            )}
          </NavLink>
        </li>
      </ul>
    </li>
  );
}

function SidebarContent({
  pending,
  role,
  onNavigate,
  authenticated = false,
  accountAction,
}: {
  role: Role;
  onNavigate?: () => void;
  pending: number;
  authenticated?: boolean;
  accountAction?: ReactNode;
}) {
  const { pathname } = useLocation();
  return (
    <>
      <Brand onNavigate={onNavigate} />
      <nav aria-label="Workspace">
        <p className="nav-label">Workspace</p>
        <ul>
          {navigationFor(role).map((page) => {
            if (role === "Internal Admin") {
              if (page.path === "/customer-applications") return null;
              if (page.path === "/customers")
                return (
                  <CustomersMenu
                    key={
                      /^\/(customers|customer-applications)(\/|$)/.test(
                        pathname,
                      )
                        ? pathname
                        : "customers"
                    }
                    pending={pending}
                    onNavigate={onNavigate}
                  />
                );
            }
            return (
              <li key={page.path}>
                <NavLink to={page.path} end onClick={onNavigate}>
                  <Icon name={page.icon} />
                  {page.label}
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="sidebar-bottom">
        <NavLink
          className="design-link"
          to="/design-system"
          end
          onClick={onNavigate}
        >
          <Icon name="grid" />
          Design system
        </NavLink>
        <div className="support-card">
          <Icon name="users" />
          <strong>Need help?</strong>
          <p>
            Your sales contact will appear here when account data is connected.
          </p>
        </div>
        {accountAction ?? (
          <Link className="exit-link" to="/login" onClick={onNavigate}>
            <Icon name="logout" />
            {authenticated ? "Account access" : "Exit preview"}
          </Link>
        )}
      </div>
    </>
  );
}

export function WorkspaceLayout({
  review,
  role,
  setRole,
  dark,
  setDark,
  identity,
  cart,
  accountAction,
}: {
  role: Role;
  review?: ReviewAdapter;
  setRole: (role: Role) => void;
  dark: boolean;
  setDark: (dark: boolean) => void;
  identity?: { displayName: string };
  cart?: ReactNode;
  accountAction?: ReactNode;
}) {
  const navigate = useNavigate();
  const drawer = useRef<HTMLDialogElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { pathname } = useLocation();
  const reviewing = /^\/customer-applications(?:\/|$)/.test(pathname);
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (!review || reviewing) return;
    const client = new ReviewClient(review);
    let request: AbortController | undefined;
    function refresh() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void client.list(0, controller.signal, 1).then(
        (page) => {
          if (!controller.signal.aborted) setPending(page.total);
        },
        () => {
          if (!controller.signal.aborted) setPending(0);
        },
      );
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request?.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [review, reviewing]);
  const profile = roleProfiles[role];
  const displayName = identity?.displayName.trim() || profile.name;
  const [firstName, ...remainingNames] = displayName.split(/\s+/);
  const lastName = remainingNames.at(-1) ?? "";
  const initials = ([...firstName][0] + ([...lastName][0] ?? "")).toUpperCase();
  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 50.01rem)");
    const closeOnDesktop = () => {
      if (desktop.matches) drawer.current?.close();
    };
    desktop.addEventListener("change", closeOnDesktop);
    return () => desktop.removeEventListener("change", closeOnDesktop);
  }, []);
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <aside className="sidebar desktop-sidebar">
        <SidebarContent
          pending={pending}
          role={role}
          authenticated={!!identity}
          accountAction={accountAction}
        />
      </aside>
      <div className="workspace">
        <header className="workspace-header">
          <Button
            className="menu-button"
            variant="secondary"
            aria-label="Workspace menu"
            aria-expanded={menuOpen}
            aria-controls="mobile-workspace"
            onClick={() => {
              drawer.current?.showModal();
              setMenuOpen(true);
            }}
          >
            <Icon name="menu" />
          </Button>
          <div className="context">
            <span className="avatar" aria-hidden="true">
              {identity ? "GP" : role.startsWith("Customer") ? "EO" : "GP"}
            </span>
            <span>
              <strong>{identity ? "Gulf Provision" : profile.company}</strong>
              <small>{role === "Sales Staff" ? "Sales workspace" : role}</small>
            </span>
          </div>
          <div className="header-actions">
            {!identity && (
              <label className="role-picker">
                <span>Preview role</span>
                <select
                  value={role}
                  onChange={(event) => {
                    if (isRole(event.target.value)) {
                      setRole(event.target.value);
                      navigate("/dashboard");
                    }
                  }}
                >
                  {roles.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </label>
            )}
            <Button
              className="icon-button"
              variant="secondary"
              aria-label="Dark theme"
              aria-pressed={dark}
              onClick={() => setDark(!dark)}
            >
              <Icon name={dark ? "sun" : "moon"} />
            </Button>
            <Link
              className="icon-button"
              to="/notifications"
              aria-label="Notifications"
            >
              <Icon name="bell" />
            </Link>
            {cart ??
              (role.startsWith("Customer") && (
                <Link
                  className="button button-secondary order-link"
                  to="/catalog"
                >
                  <Icon name="cart" />
                  Order
                </Link>
              ))}
            <div className="profile">
              <span className="avatar" aria-hidden="true">
                {identity ? initials : profile.initials}
              </span>
              <span>
                <strong>{displayName}</strong>
                <small>{profile.subtitle}</small>
              </span>
            </div>
          </div>
        </header>
        <div className="preview-notice">
          <Badge tone={identity ? "info" : "warning"}>
            {identity ? "Session connected" : "Shell preview"}
          </Badge>
          <span>
            {identity
              ? "Account verified. Business screens still identify their own connection status."
              : "Sample personas only. Sign-in and business data are not connected."}
          </span>
        </div>
        <main id="main-content" tabIndex={-1}>
          {(role === "Customer Admin" || role === "Customer User") && (
            <OrderNavigation />
          )}
          <Outlet context={review ? setPending : null} />
        </main>
      </div>
      {typeof document !== "undefined" &&
        createPortal(
          <dialog
            ref={drawer}
            id="mobile-workspace"
            className="mobile-drawer"
            aria-labelledby="drawer-heading"
            onClose={() => setMenuOpen(false)}
          >
            <h2 id="drawer-heading" className="visually-hidden">
              Workspace menu
            </h2>
            <Button
              className="drawer-close"
              variant="secondary"
              aria-label="Close workspace menu"
              onClick={() => drawer.current?.close()}
            >
              <Icon name="close" />
            </Button>
            <div className="sidebar">
              <SidebarContent
                pending={pending}
                role={role}
                authenticated={!!identity}
                accountAction={accountAction}
                onNavigate={() => drawer.current?.close()}
              />
            </div>
          </dialog>,
          document.body,
        )}
    </div>
  );
}
