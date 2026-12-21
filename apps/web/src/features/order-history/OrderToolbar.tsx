import { Pagination } from "../../shared/Pagination";
import type { ComponentProps } from "react";
import type { ReactNode } from "react";
import { Link } from "react-router";
import { adminOrderGroups } from "@b2b-portal/contracts";
import { Icon } from "../../shared/Icon";
import { RefreshButton } from "../../shared/ui";
import { historyStatuses, statusNames, type HistoryFilters } from "./api";
import "./order-toolbar.css";
const allStatuses = ["DRAFT", ...historyStatuses];
const views = [
  { status: "all", label: "All orders", members: allStatuses },
  {
    status: "PENDING_CUSTOMER_CONFIRMATION",
    label: "Requires action",
    members: ["PENDING_CUSTOMER_CONFIRMATION"],
  },
  { status: "OPEN", label: "Open", members: adminOrderGroups.OPEN },
  {
    status: "COMPLETED",
    label: "Completed",
    members: adminOrderGroups.COMPLETED,
  },
  { status: "DRAFT", label: "Drafts", members: ["DRAFT"] },
];

export function OrderActions({
  children,
  busy,
  reload,
  label = "Refresh order list",
}: {
  children?: ReactNode;
  busy: boolean;
  reload: () => void;
  label?: string;
}) {
  return (
    <div className="order-heading-actions">
      {children ?? (
        <Link className="button button-primary" to="/orders?create=1">
          <Icon name="plus" />
          Create order
        </Link>
      )}
      <RefreshButton unavailable={busy} onClick={reload} label={label} />
    </div>
  );
}
export function OrderToolbar<T extends HistoryFilters>({
  filters,
  change,
  update,
  counts,
  picker,
  directory,
  children,

  drafts = false,
}: {
  filters: T;
  change: (next: T) => void;
  update: (next: T) => void;
  counts?: Record<string, number>;
  picker?: ReactNode;
  directory?: ReactNode;
  children?: ReactNode;

  drafts?: boolean;
}) {
  return (
    <>
      <form
        className={
          picker ? "order-filters" : "order-filters order-filters-single"
        }
        onSubmit={(e) => {
          e.preventDefault();
          change({ ...filters });
        }}
      >
        <label className="order-search">
          <span className="visually-hidden">Search order number</span>
          <Icon name="search" />
          <input
            type="search"
            placeholder="Search by order number"
            maxLength={128}
            value={filters.search}
            onChange={(e) => update({ ...filters, search: e.target.value })}
          />
        </label>
        {picker}
        <label className="field">
          <span>
            From<span className="visually-hidden"> (UTC)</span>
          </span>
          <input
            type="date"
            value={filters.from}
            onChange={(e) => change({ ...filters, from: e.target.value })}
          />
        </label>
        <label className="field">
          <span>
            To<span className="visually-hidden"> (UTC)</span>
          </span>
          <input
            type="date"
            value={filters.to}
            onChange={(e) => change({ ...filters, to: e.target.value })}
          />
        </label>
        <label className="field">
          <span className="visually-hidden">Order status</span>
          <select
            value={filters.status}
            onChange={(e) => change({ ...filters, status: e.target.value })}
          >
            <option value="all">All statuses</option>
            {Object.hasOwn(adminOrderGroups, filters.status) && (
              <option value={filters.status}>
                {filters.status === "OPEN" ? "Open orders" : "Completed orders"}
              </option>
            )}
            {(drafts ? allStatuses : historyStatuses).map((s) => (
              <option key={s} value={s}>
                {statusNames[s] ?? "Draft"}
              </option>
            ))}
          </select>
        </label>
      </form>
      {directory}
      <div className="order-view-bar">
        <div className="order-views" role="group" aria-label="Order views">
          {views
            .filter((v) => drafts || v.status !== "DRAFT")
            .map(({ status, label, members }) => (
              <button
                key={status}
                type="button"
                aria-pressed={filters.status === status}
                onClick={() => change({ ...filters, status })}
              >
                {label}{" "}
                <strong>
                  {counts
                    ? members.reduce((n, key) => n + (counts[key] ?? 0), 0)
                    : "…"}
                </strong>
              </button>
            ))}
        </div>
        {children}
      </div>
    </>
  );
}

export function OrderPagination({
  pageSize,
  onPageSize,
  ...props
}: ComponentProps<typeof Pagination> & {
  pageSize: number;
  onPageSize: (size: number) => void;
}) {
  const { offset, total } = props;
  return (
    <footer className="order-footer">
      <div className="order-page-settings">
        <label className="order-page-size">
          Rows per page
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
          >
            {[5, 10, 20].map((n) => (
              <option value={n} key={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <span aria-live="polite">
          {total && offset < total
            ? `${offset + 1}\u2013${Math.min(offset + pageSize, total)} of ${total}`
            : "0"}{" "}
          {total === 1 ? "order" : "orders"}
        </span>
      </div>
      <Pagination {...props} pageSize={pageSize} />
    </footer>
  );
}
