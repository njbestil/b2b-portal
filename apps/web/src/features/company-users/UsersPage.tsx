import { TablePagination } from "../../shared/TablePagination";
import { Drawer } from "../../shared/Drawer";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import {
  Badge,
  Button,
  Field,
  TableEmptyRow,
  RefreshButton,
} from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { useAuth } from "../authentication/AuthContext";
import {
  CompanyUsersClient,
  blankNewUser,
  newUserErrors,
  canDeactivate,
  type CompanyUser,
  type NewUser,
} from "./api";
import "./users.css";
export function UsersTable({
  items,
  ownId,
  busy,
  onDeactivate,
}: {
  items: CompanyUser[];
  ownId: string;
  busy: boolean;
  onDeactivate: (u: CompanyUser) => void;
}) {
  return (
    <article className="panel company-users-panel table-directory">
      <div
        className="company-users-table-wrap card-table"
        role="region"
        aria-label="Company users"
        tabIndex={0}
      >
        <table className="data-table company-users-table">
          <caption className="visually-hidden">
            Customer accounts in your company
          </caption>
          <thead>
            <tr>
              {[
                "Name",
                "Email",
                "Role",
                "Status",
                "First sign-in",
                "Actions",
              ].map((h) => (
                <th key={h} scope="col">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {!items.length && (
              <TableEmptyRow columns={6}>
                No customer accounts are available on this page.
              </TableEmptyRow>
            )}
            {items.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.displayName}</strong>
                </td>
                <td>{u.email ?? "Not available"}</td>
                <td>
                  {u.role === "CUSTOMER_ADMIN"
                    ? "Customer Admin"
                    : "Customer User"}
                </td>
                <td>
                  <Badge tone={u.status === "ACTIVE" ? "success" : "neutral"}>
                    {u.status}
                  </Badge>
                </td>
                <td>
                  {u.mustChangePassword === null
                    ? "Not recorded"
                    : u.mustChangePassword
                      ? "Password change required"
                      : "Completed"}
                </td>
                <td>
                  {canDeactivate(u, ownId) ? (
                    <Button
                      variant="secondary"
                      unavailable={busy}
                      onClick={() => onDeactivate(u)}
                    >
                      Deactivate
                      <span className="visually-hidden"> {u.displayName}</span>
                    </Button>
                  ) : u.role === "CUSTOMER_ADMIN" ? (
                    "Customer Admin account"
                  ) : (
                    "No available action"
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}
export function CreateUserForm({
  busy,
  onCreate,
  onCancel,
}: {
  busy: boolean;
  onCreate: (v: NewUser) => Promise<void>;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState({ ...blankNewUser }),
    [errors, setErrors] = useState<ReturnType<typeof newUserErrors>>({}),
    id = useId(),
    summary = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => {
    if (Object.keys(errors).length) summary.current?.focus();
  }, [errors]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found = newUserErrors(draft);
    setErrors(found);
    if (Object.keys(found).length) return;
    const input = { ...draft };
    setDraft((p) => ({ ...p, temporaryPassword: "" }));
    await onCreate(input);
  }
  const labels = {
    displayName: "Full name",
    email: "Business email",
    temporaryPassword: "Temporary password",
  };
  return (
    <section
      className="panel company-users-create"
      aria-labelledby={id + "-title"}
    >
      <h2 id={id + "-title"} tabIndex={-1} ref={heading}>
        Create Customer User
      </h2>
      <p>
        The new user must replace their temporary password at first sign-in.
        Share access details through a protected channel.
      </p>
      <form onSubmit={(e) => void submit(e)} noValidate>
        <div ref={summary} tabIndex={-1}>
          {Object.keys(errors).length > 0 && (
            <>
              <h3>Check user details</h3>
              <ul>
                {Object.values(errors).map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <div className="company-users-fields">
          {(Object.keys(labels) as (keyof NewUser)[]).map((k) => (
            <div key={k}>
              <Field
                label={labels[k]}
                type={
                  k === "temporaryPassword"
                    ? "password"
                    : k === "email"
                      ? "email"
                      : "text"
                }
                autoComplete={
                  k === "temporaryPassword"
                    ? "new-password"
                    : k === "email"
                      ? "email"
                      : "name"
                }
                value={draft[k]}
                disabled={busy}
                required
                maxLength={
                  k === "displayName" ? 160 : k === "email" ? 254 : 1024
                }
                aria-invalid={!!errors[k]}
                aria-describedby={errors[k] ? id + "-" + k : undefined}
                onChange={(e) =>
                  setDraft((p) => ({ ...p, [k]: e.target.value }))
                }
              />
              {errors[k] && (
                <p className="field-error" id={id + "-" + k}>
                  {errors[k]}
                </p>
              )}
            </div>
          ))}
        </div>
        <p>Role: Customer User</p>
        <div className="company-users-actions">
          <Button icon="plus" type="submit">
            Create user
          </Button>
          <Button variant="secondary" unavailable={busy} onClick={onCancel}>
            Cancel
          </Button>
        </div>
      </form>
    </section>
  );
}
function DeactivationDialog({
  target,
  onCancel,
  onConfirm,
}: {
  target: CompanyUser | null;
  onCancel: () => void;
  onConfirm: (u: CompanyUser) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!target || !dialog) return;
    const previous = document.activeElement;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog?.open) dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, [target]);
  if (!target || typeof document === "undefined") return null;
  return createPortal(
    <dialog
      ref={ref}
      className="company-users-dialog"
      aria-labelledby={id}
      onCancel={onCancel}
      onClose={onCancel}
    >
      <h2 id={id}>Deactivate {target.displayName}?</h2>
      <p>
        This user will lose sign-in access. Their previous orders and history
        will be kept.
      </p>
      <div className="company-users-actions">
        <Button variant="secondary" onClick={onCancel}>
          Keep active
        </Button>
        <Button variant="danger" onClick={() => onConfirm(target)}>
          Confirm deactivation
        </Button>
      </div>
    </dialog>,
    document.body,
  );
}
function UsersPage({
  client,
  ownId,
}: {
  client: CompanyUsersClient;
  ownId: string;
}) {
  const [pageSize, setPageSize] = useState(5),
    [offset, setOffset] = useState(0),
    [creating, setCreating] = useState(false),
    [target, setTarget] = useState<CompanyUser | null>(null),
    [message, setMessage] = useState(""),
    status = useRef<HTMLParagraphElement>(null),
    read = useCallback(
      (s: AbortSignal) => client.list(offset, s),
      [client, offset],
    ),
    { state, model, reload } = useRemote(read),
    busy = state.busy || state.needsReload;
  useEffect(() => {
    if (message && !state.busy) status.current?.focus();
  }, [message, state.busy]);
  async function create(input: NewUser) {
    setMessage("");
    const saved = await model.write(async (_data, s) => {
      const user = await client.create(input, s);
      setMessage(
        `Created ${user.displayName}. First sign-in requires a password change.`,
      );
      return client.list(offset, s);
    });
    if (saved) setCreating(false);
  }
  async function deactivate(user: CompanyUser) {
    setTarget(null);
    setMessage("");
    const saved = await model.write(async (_data, s) => {
      await client.deactivate(user, s);
      return client.list(offset, s);
    });
    if (saved) setMessage(`${user.displayName} was deactivated.`);
  }
  return (
    <Page
      title="Company users"
      eyebrow="Customer-side access"
      description="Create and manage operational buyers for your company only."
      actions={
        <div className="page-header-actions">
          <Button
            icon="plus"
            unavailable={busy || creating || !state.data}
            onClick={() => setCreating(true)}
          >
            Create Customer User
          </Button>
          <RefreshButton
            variant="secondary"
            unavailable={state.busy}
            onClick={() => {
              setMessage("");
              reload();
            }}
            label="Refresh users"
          />
        </div>
      }
    >
      <p className="scope-note">
        You can create Customer Users only. Customer Admin accounts and other
        companies are outside these management actions.
      </p>
      <p role="status" ref={status} tabIndex={-1}>
        {state.busy
          ? "Loading or updating company users…"
          : message ||
            (state.data ? `${state.data.total} company accounts` : "")}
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
      {state.needsReload && (
        <p>
          Refresh the latest users before another action. A request whose
          outcome is unknown will not be repeated automatically.
        </p>
      )}
      {creating && (
        <Drawer title="Create Customer User" onClose={() => setCreating(false)}>
          <CreateUserForm
            busy={busy}
            onCreate={create}
            onCancel={() => setCreating(false)}
          />
        </Drawer>
      )}{" "}
      {state.data && (
        <>
          <UsersTable
            items={state.data.items.slice(0, pageSize)}
            ownId={ownId}
            busy={busy}
            onDeactivate={setTarget}
          />
          <TablePagination
            noun="user"
            plural="users"
            pageSize={pageSize}
            onPageSize={(n) => {
              setOffset(0);
              setPageSize(n);
            }}
            offset={offset}
            total={state.data.total}
            busy={state.busy}
            onPageChange={(next) => {
              setOffset(next);
              setCreating(false);
            }}
            label="User pages"
          />
        </>
      )}
      <DeactivationDialog
        target={target}
        onCancel={() => setTarget(null)}
        onConfirm={(u) => void deactivate(u)}
      />
    </Page>
  );
}
export function CompanyUsersEntry() {
  const { user, client } = useAuth(),
    adapter = useMemo(
      () => (user ? new CompanyUsersClient(client, user) : null),
      [client, user],
    );
  if (
    !user ||
    user.role !== "CUSTOMER_ADMIN" ||
    !user.companyId ||
    user.mustChangePassword ||
    !adapter
  )
    return (
      <Page
        title="Company users"
        description="Sign in with a Customer Admin account to manage company users."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return (
    <UsersPage
      key={user.id + ":" + user.companyId}
      client={adapter}
      ownId={user.id}
    />
  );
}
