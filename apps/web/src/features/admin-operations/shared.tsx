import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Link, useLocation } from "react-router";
import { navigationFor } from "../../shell/navigation";
import { RemoteModel, remoteMessage } from "../../shared/remote";
import { Pagination } from "../../shared/Pagination";
export function useResource<T>(read: (signal: AbortSignal) => Promise<T>) {
  const model = useMemo(() => new RemoteModel<T>(), []),
    state = useSyncExternalStore(
      model.subscribe,
      model.snapshot,
      model.snapshot,
    );
  useEffect(() => {
    void model.load(read);
    return () => model.cancel();
  }, [model, read]);
  return { ...state, model, refresh: () => void model.load(read) };
}
export function ResourceStatus({
  state,
}: {
  state: ReturnType<RemoteModel<unknown>["snapshot"]>;
}) {
  return (
    <>
      <p role="status">
        {state.busy
          ? "Loading or saving…"
          : state.saved
            ? "Operation confirmed. Review the current record."
            : ""}
      </p>
      <div role="alert">
        {state.error ? remoteMessage(state.error, state.needsReload) : ""}
      </div>
    </>
  );
}
export function AdminNavigation() {
  const { pathname } = useLocation();
  const sidebar = new Set<string>(
    navigationFor("Internal Admin").map((page) => page.path),
  );
  const destinations = [
    { path: "/customers", label: "Customers" },
    { path: "/sales-staff", label: "Sales Staff" },
    { path: "/erp-integrations", label: "ERP integrations" },
    { path: "/customer-applications", label: "Applications" },
  ].filter((item) => item.path !== pathname && !sidebar.has(item.path));
  return destinations.length ? (
    <nav className="admin-ops-links" aria-label="Additional operations">
      {destinations.map((item) => (
        <Link key={item.path} to={item.path}>
          {item.label}
        </Link>
      ))}
    </nav>
  ) : null;
}
export function Paging({
  offset,
  total,
  busy,
  setOffset,
  label = "Table pages",
}: {
  offset: number;
  total: number;
  busy: boolean;
  setOffset: (offset: number) => void;
  label?: string;
}) {
  return (
    <Pagination
      offset={offset}
      total={total}
      busy={busy}
      onPageChange={setOffset}
      label={label}
    />
  );
}

export const recordedDate = (v: string) => (
  <time dateTime={v}>{new Date(v).toLocaleString("en-AE")}</time>
);
