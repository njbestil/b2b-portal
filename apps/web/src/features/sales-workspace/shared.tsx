import type { ReactNode } from "react";
import { Button } from "../../shared/ui";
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
    <div className="catalog-pagination">
      <Button
        variant="secondary"
        unavailable={busy || offset === 0}
        onClick={() => setOffset(Math.max(0, offset - 20))}
      >
        Previous
      </Button>
      <span>
        Page {offset / 20 + 1} · {total} records
      </span>
      <Button
        variant="secondary"
        unavailable={busy || offset + 20 >= total || offset + 20 > 100000}
        onClick={() => setOffset(offset + 20)}
      >
        Next
      </Button>
    </div>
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
