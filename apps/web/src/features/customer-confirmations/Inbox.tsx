import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { useAuth } from "../authentication/AuthContext";
import { ConfirmationClient } from "./api";
import { Page } from "../../shell/pages";
import { Button, TableEmptyRow } from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
export function Inbox() {
  const { user, client } = useAuth();
  const adapter = useMemo(
    () =>
      user?.companyId && !user.mustChangePassword
        ? new ConfirmationClient(client, user)
        : null,
    [user, client],
  );
  return adapter ? (
    <Requests client={adapter} key={user!.id} />
  ) : (
    <p>Sign in with a customer account.</p>
  );
}
function Requests({ client }: { client: ConfirmationClient }) {
  const [offset, setOffset] = useState(0);
  const read = useCallback(
    (signal: AbortSignal) => client.inbox(offset, signal),
    [client, offset],
  );
  const { state, reload } = useRemote(read);
  return (
    <Page
      title="Order confirmations"
      description="Requests awaiting your decision or final submission."
    >
      <Link className="button button-secondary back-link" to="/orders">
        Back to orders
      </Link>
      {state.busy ? (
        <p role="status">Loading requests�</p>
      ) : state.error ? (
        <RemoteFailure error={state.error} reload={reload} />
      ) : (
        state.data && (
          <>
            <div className="panel card-table">
              <table aria-label="Confirmation inbox">
                <thead>
                  <tr>
                    <th scope="col">Order</th>
                    <th scope="col">Requested</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {!state.data.items.length && (
                    <TableEmptyRow columns={3}>
                      No requests on this page.
                    </TableEmptyRow>
                  )}
                  {state.data.items.map((r) => (
                    <tr key={r.id}>
                      <th scope="row">{r.id.slice(0, 8)}</th>
                      <td>
                        {new Date(r.date).toLocaleString("en-AE", {
                          timeZone: "Asia/Dubai",
                        })}
                      </td>
                      <td>
                        <Link
                          className="button button-secondary"
                          to={"/orders/confirmations/" + r.id}
                        >
                          {r.submit ? "Review final prices" : "Review request"}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <nav aria-label="Confirmation pages">
              <Button
                variant="secondary"
                unavailable={!offset}
                onClick={() => setOffset(offset - 20)}
              >
                Previous
              </Button>{" "}
              Page {offset / 20 + 1}{" "}
              <Button
                variant="secondary"
                unavailable={!state.data.more}
                onClick={() => setOffset(offset + 20)}
              >
                Next
              </Button>
            </nav>
          </>
        )
      )}
    </Page>
  );
}
