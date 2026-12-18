import { Pagination } from "../../shared/Pagination";
import type { ReactNode } from "react";

import { RemoteFailure } from "../../shared/remote-ui";
import type { RemoteState } from "../../shared/remote";
export function SalesStatus({
  state,
  reload,
}: {
  state: RemoteState<unknown>;
  reload: () => void;
}) {
  return (
    <>
      <p role="status">
        {state.busy
          ? "Loading or saving…"
          : state.saved
            ? "Operation confirmed."
            : ""}
      </p>
      <div role="alert">
        {state.error && (
          <RemoteFailure
            error={state.error}
            mutation={state.needsReload}
            reload={reload}
          />
        )}
      </div>
    </>
  );
}
export function SalesPaging({
  offset,
  total,
  busy,
  setOffset,
}: {
  offset: number;
  total: number;
  busy: boolean;
  setOffset: (n: number) => void;
}) {
  return (
    <>
      <p>{total} records</p>
      <Pagination
        label="Sales records"
        offset={offset}
        total={total}
        onPageChange={setOffset}
        busy={busy}
      />
    </>
  );
}
export function SalesPanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="panel sales-panel">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
