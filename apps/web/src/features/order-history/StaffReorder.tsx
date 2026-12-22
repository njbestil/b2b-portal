import { useState } from "react";
import { Link } from "react-router";
import { Button } from "../../shared/ui";
import { useAuth } from "../authentication/AuthContext";
import { SalesClient } from "../sales-workspace/api";
import { canReorder } from "./reorder-notices";
export function StaffReorder({
  companyId,
  id,
  status,
}: {
  companyId: string;
  id: string;
  status: string;
}) {
  const { client, user } = useAuth(),
    [source, setSource] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(false),
    [result, setResult] = useState<{ id: string; notices: string[] }>();
  if (!user || !canReorder(status)) return null;
  const admin = user.role === "INTERNAL_ADMIN";
  const base = admin
    ? "/orders?compose=" + companyId
    : "/customers/" + companyId + "/assisted-order";
  async function create() {
    if (!source || busy || !user) return;
    setBusy(true);
    try {
      setResult(
        await new SalesClient(client, user, admin).reorder(
          companyId,
          id,
          source,
          new AbortController().signal,
        ),
      );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="history-reorder-note" aria-label="Reorder">
      <h3>Reorder as a new draft</h3>
      <p>
        Review current prices, availability and delivery address.
        {!admin && " Customer confirmation is required."}
      </p>
      {result ? (
        <div role="status">
          {result.notices.map((n) => (
            <p key={n}>{n}</p>
          ))}
          <Link
            className="button button-primary"
            to={base + (admin ? "&" : "?") + "draft=" + result.id}
          >
            Open new draft
          </Link>
        </div>
      ) : error ? (
        <p role="alert">
          Unable to verify the new draft. Check that the original has purchase
          details and that you still have access.{" "}
          <Link className="button button-secondary" to={base}>
            Check drafts
          </Link>
        </p>
      ) : (
        <div className="form-actions">
          <label>
            New order source
            <select
              value={source}
              disabled={busy}
              onChange={(e) => setSource(e.target.value)}
            >
              <option value="">Select source</option>
              {Object.entries({
                PHONE: "Phone",
                WHATSAPP: "WhatsApp",
                EMAIL: "Email",
                WALK_IN: "Walk-in",
                PURCHASE_ORDER: "Purchase order",
                INTERNAL: "Internal",
              }).map(([key, label]) => (
                <option value={key} key={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="secondary"
            icon="plus"
            unavailable={!source || busy}
            onClick={() => void create()}
          >
            {busy ? "Creating�" : "Create reorder draft"}
          </Button>
        </div>
      )}
    </section>
  );
}
