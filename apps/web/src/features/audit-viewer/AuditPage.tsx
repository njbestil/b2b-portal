import { TablePagination } from "../../shared/TablePagination";
import { Drawer } from "../../shared/Drawer";

import { useCallback, useMemo, useState } from "react";
import { Page } from "../../shell/pages";
import {
  RecordSummary,
  Badge,
  Button,
  Field,
  TableEmptyRow,
  RefreshButton,
  FilterActions,
  MoreFilters,
} from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { useAuth } from "../authentication/AuthContext";
import {
  AuditClient,
  auditRoles,
  emptyAuditFilters,
  type AuditFilters,
  type AuditEntry,
} from "./api";
import "./audit.css";
export function AuditDetails({ entry }: { entry: AuditEntry }) {
  return (
    <>
      <RecordSummary
        icon="clock"
        title={entry.action}
        subtitle={new Date(entry.createdAt).toLocaleString("en-AE")}
      >
        <Badge>{entry.targetType}</Badge>
      </RecordSummary>
      <dl className="audit-details">
        {Object.entries({
          "Record ID": entry.id,
          "Company ID": entry.companyId ?? "None",
          "Target ID": entry.targetId ?? "None",
          ...entry.metadata,
        }).map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{Array.isArray(v) ? v.join(", ") : v}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
const extraFields = [
  "actorUserId",
  "companyId",
  "targetType",
  "targetId",
] as const;
function AuditPage({ client }: { client: AuditClient }) {
  const [inputs, setInputs] = useState({ ...emptyAuditFilters }),
    [filters, setFilters] = useState({ ...emptyAuditFilters }),
    [pageSize, setPageSize] = useState(5),
    [offset, setOffset] = useState(0),
    [selected, setSelected] = useState<AuditEntry | null>(null),
    read = useCallback(
      (signal: AbortSignal) => client.list(filters, offset, signal),
      [client, filters, offset],
    ),
    { state, reload } = useRemote(read);
  function apply(next: AuditFilters) {
    setFilters({ ...next });
    setOffset(0);
  }
  function reset(next: AuditFilters) {
    setInputs(next);
    apply(next);
  }
  const change = (k: keyof AuditFilters, v: string) =>
    setInputs((p) => ({ ...p, [k]: v }));
  return (
    <Page
      title="Audit logs"
      eyebrow="Governance"
      description="Immutable record of important portal activity."
      actions={
        <div className="page-header-actions">
          <RefreshButton
            variant="secondary"
            unavailable={state.busy}
            onClick={reload}
            label="Refresh records"
          />
        </div>
      }
    >
      <div className="filter-region">
        <form
          className="audit-filters"
          onSubmit={(e) => {
            e.preventDefault();
            if (!state.busy) apply(inputs);
          }}
        >
          <Field
            label="From date (UTC)"
            type="date"
            value={inputs.from}
            onChange={(e) => change("from", e.target.value)}
          />
          <Field
            label="To date (UTC)"
            type="date"
            value={inputs.to}
            onChange={(e) => change("to", e.target.value)}
          />
          <label className="field">
            Role
            <select
              value={inputs.actorRole}
              onChange={(e) => change("actorRole", e.target.value)}
            >
              <option value="">All roles</option>
              {auditRoles.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <Field
            label="Action"
            placeholder="order.submitted"
            maxLength={64}
            value={inputs.action}
            onChange={(e) => change("action", e.target.value)}
          />
          <FilterActions
            busy={state.busy}
            clear={() => reset({ ...emptyAuditFilters })}
          />
          <MoreFilters
            busy={state.busy}
            count={extraFields.filter((key) => inputs[key]).length}
            apply={() => apply(inputs)}
            clear={() => {
              const next = { ...inputs };
              for (const key of extraFields) next[key] = "";
              reset(next);
            }}
          >
            <Field
              label="Actor user ID"
              value={inputs.actorUserId}
              maxLength={36}
              onChange={(e) => change("actorUserId", e.target.value)}
            />
            <Field
              label="Target type"
              placeholder="order"
              maxLength={64}
              value={inputs.targetType}
              onChange={(e) => change("targetType", e.target.value)}
            />
            <Field
              label="Target ID"
              value={inputs.targetId}
              maxLength={36}
              onChange={(e) => change("targetId", e.target.value)}
            />
            <Field
              label="Company ID"
              value={inputs.companyId}
              maxLength={36}
              onChange={(e) => change("companyId", e.target.value)}
            />
          </MoreFilters>{" "}
        </form>
      </div>
      <p role="status">
        {state.busy
          ? "Loading audit records…"
          : state.data
            ? `${state.data.total} matching audit records`
            : ""}
      </p>
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data && (
        <>
          <article className="panel audit-panel table-directory">
            <div
              className="audit-table card-table"
              role="region"
              aria-label="Audit records"
              tabIndex={0}
            >
              <table className="audit-records">
                <caption className="visually-hidden">
                  Audit records, newest first
                </caption>
                <thead>
                  <tr>
                    {[
                      "Timestamp",
                      "User ID",
                      "Role",
                      "Action",
                      "Target",
                      "Record",
                    ].map((h) => (
                      <th key={h} scope="col">
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {!state.data.items.length && (
                    <TableEmptyRow columns={6}>
                      No audit records match these filters.
                    </TableEmptyRow>
                  )}
                  {state.data.items.slice(0, pageSize).map((r) => (
                    <tr key={r.id}>
                      <td>
                        <time dateTime={r.createdAt}>
                          {new Date(r.createdAt).toLocaleString("en-AE")}
                        </time>
                      </td>
                      <td>{r.actorUserId ?? "System / anonymous"}</td>
                      <td>{r.actorRole ?? "None"}</td>
                      <td>{r.action}</td>
                      <td>{r.targetType}</td>
                      <td>
                        <Button
                          variant="secondary"
                          aria-haspopup="dialog"
                          aria-label={"Inspect record " + r.id}
                          onClick={() => setSelected(r)}
                        >
                          Inspect record
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination
              noun="record"
              plural="records"
              pageSize={pageSize}
              onPageSize={(n) => {
                setOffset(0);
                setPageSize(n);
              }}
              offset={offset}
              total={state.data.total}
              busy={state.busy}
              onPageChange={setOffset}
              label="Audit pages"
            />
          </article>
        </>
      )}
      {selected && (
        <Drawer title="Audit record details" onClose={() => setSelected(null)}>
          <AuditDetails entry={selected} />
        </Drawer>
      )}
    </Page>
  );
}
export function AuditEntryPage() {
  const { user, client } = useAuth(),
    adapter = useMemo(
      () => (user ? new AuditClient(client, user) : null),
      [client, user],
    );
  if (
    !user ||
    user.role !== "INTERNAL_ADMIN" ||
    user.companyId !== null ||
    user.mustChangePassword ||
    !adapter
  )
    return (
      <Page
        title="Audit logs"
        description="Sign in with a normal Internal Admin account."
      >
        <p>Audit records are unavailable in this workspace.</p>
      </Page>
    );
  return <AuditPage key={user.id} client={adapter} />;
}
