import { RecordSummary, Badge } from "../../shared/ui";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import { Button, Field, RefreshButton } from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { useAuth } from "../authentication/AuthContext";
import {
  ProfileClient,
  contactErrors,
  passwordErrors,
  type SelfProfile,
} from "./api";
import "./profile.css";
export function ContactForm({
  profile,
  busy,
  onSave,
}: {
  profile: SelfProfile;
  busy: boolean;
  onSave: (name: string, mobile: string) => Promise<void>;
}) {
  const [name, setName] = useState(profile.displayName),
    [mobile, setMobile] = useState(profile.mobile ?? ""),
    [errors, setErrors] = useState({ displayName: "", mobile: "" }),
    summary = useRef<HTMLDivElement>(null),
    id = useId();
  useEffect(() => {
    if (Object.values(errors).some(Boolean)) summary.current?.focus();
  }, [errors]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found = contactErrors(name, mobile);
    setErrors(found);
    if (!Object.values(found).some(Boolean)) await onSave(name, mobile);
  }
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="profile-form">
      <h2>Contact details</h2>
      <div ref={summary} tabIndex={-1}>
        {Object.values(errors).some(Boolean) && (
          <>
            <h3>Check contact details</h3>
            <ul>
              {Object.values(errors)
                .filter(Boolean)
                .map((e) => (
                  <li key={e}>{e}</li>
                ))}
            </ul>
          </>
        )}
      </div>
      <Field
        label="Full name"
        value={name}
        maxLength={160}
        autoComplete="name"
        required
        disabled={busy}
        aria-invalid={!!errors.displayName}
        aria-describedby={errors.displayName ? id + "-name" : undefined}
        onChange={(e) => setName(e.target.value)}
      />
      {errors.displayName && (
        <p className="field-error" id={id + "-name"}>
          {errors.displayName}
        </p>
      )}
      <Field
        label="Business email"
        value={profile.email ?? ""}
        readOnly
        hint={
          profile.email
            ? "Login email is read-only."
            : "No business email is recorded."
        }
      />
      <Field
        label="Mobile number"
        type="tel"
        value={mobile}
        maxLength={40}
        autoComplete="tel"
        disabled={busy}
        aria-invalid={!!errors.mobile}
        aria-describedby={errors.mobile ? id + "-mobile" : undefined}
        onChange={(e) => setMobile(e.target.value)}
        hint="Optional. Leave empty to remove the recorded number."
      />
      {errors.mobile && (
        <p className="field-error" id={id + "-mobile"}>
          {errors.mobile}
        </p>
      )}
      <Button type="submit" unavailable={busy}>
        Save contact details
      </Button>
    </form>
  );
}
export function SecurityForm({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (current: string, next: string, confirm: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState({
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    }),
    [errors, setErrors] = useState({
      currentPassword: "",
      newPassword: "",
      confirmPassword: "",
    }),
    summary = useRef<HTMLDivElement>(null),
    id = useId();
  useEffect(() => {
    if (Object.values(errors).some(Boolean)) summary.current?.focus();
  }, [errors]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const found = passwordErrors(
      draft.currentPassword,
      draft.newPassword,
      draft.confirmPassword,
    );
    setErrors(found);
    if (Object.values(found).some(Boolean)) return;
    const input = { ...draft };
    setDraft({ currentPassword: "", newPassword: "", confirmPassword: "" });
    await onSave(
      input.currentPassword,
      input.newPassword,
      input.confirmPassword,
    );
  }
  const labels = {
    currentPassword: "Current password",
    newPassword: "New password",
    confirmPassword: "Confirm new password",
  };
  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="profile-form">
      <h2>Account security</h2>
      <p>
        Changing your password ends all current sessions and requires a new
        sign-in.
      </p>
      <div ref={summary} tabIndex={-1}>
        {Object.values(errors).some(Boolean) && (
          <>
            <h3>Check password details</h3>
            <ul>
              {Object.values(errors)
                .filter(Boolean)
                .map((e) => (
                  <li key={e}>{e}</li>
                ))}
            </ul>
          </>
        )}
      </div>
      {(Object.keys(labels) as (keyof typeof labels)[]).map((k) => (
        <div key={k}>
          <Field
            label={labels[k]}
            type="password"
            value={draft[k]}
            autoComplete={
              k === "currentPassword" ? "current-password" : "new-password"
            }
            maxLength={1024}
            required
            disabled={busy}
            aria-invalid={!!errors[k]}
            aria-describedby={errors[k] ? id + "-" + k : undefined}
            onChange={(e) => setDraft((p) => ({ ...p, [k]: e.target.value }))}
          />
          {errors[k] && (
            <p id={id + "-" + k} className="field-error">
              {errors[k]}
            </p>
          )}
        </div>
      ))}
      <p>
        Use at least 8 characters, an uppercase letter, a number and a symbol.
      </p>
      <Button type="submit" unavailable={busy}>
        Change password and sign out
      </Button>
    </form>
  );
}
function ProfilePage({ client }: { client: ProfileClient }) {
  const read = useCallback((s: AbortSignal) => client.read(s), [client]),
    { state, model, reload } = useRemote(read),
    [message, setMessage] = useState(""),
    status = useRef<HTMLParagraphElement>(null),
    busy = state.busy || state.needsReload;
  useEffect(() => {
    if (message) status.current?.focus();
  }, [message]);
  async function save(name: string, mobile: string) {
    setMessage("");
    const saved = await model.write((p, s) =>
      client.update(p, name, mobile, s),
    );
    if (saved) setMessage("Contact details saved.");
  }
  async function password(current: string, next: string, confirm: string) {
    setMessage("");
    await model.write(async (p, s) => {
      await client.password(current, next, confirm, s);
      return p;
    });
  }
  return (
    <Page
      title="Profile"
      eyebrow="Your account"
      description="Manage your contact details and account security."
    >
      <div className="profile-workspace">
        <div className="profile-actions">
          <RefreshButton
            variant="secondary"
            unavailable={state.busy}
            onClick={() => {
              setMessage("");
              reload();
            }}
            label="Refresh profile"
          />
        </div>
        <p role="status" ref={status} tabIndex={-1}>
          {state.busy ? "Loading or updating profile…" : message}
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
            Refresh before another action. Requests are never repeated
            automatically.
          </p>
        )}
        {state.data && (
          <>
            <section className="panel profile-details">
              <RecordSummary
                icon="users"
                title={state.data.displayName}
                subtitle={state.data.role.replaceAll("_", " ")}
              >
                <Badge tone="success">Active</Badge>
              </RecordSummary>
              {state.data.companyId && (
                <details className="order-refs">
                  <summary>Company ID</summary>
                  {state.data.companyId}
                </details>
              )}
              <ContactForm
                key={state.data.version}
                profile={state.data}
                busy={busy}
                onSave={save}
              />
            </section>
            <section className="panel profile-details">
              <SecurityForm busy={busy} onSave={password} />
            </section>
          </>
        )}
      </div>
    </Page>
  );
}
export function ProfileEntry() {
  const { user, client } = useAuth(),
    id = user?.id,
    companyId = user?.companyId,
    role = user?.role,
    restricted = user?.mustChangePassword,
    adapter = useMemo(
      () =>
        id && role && companyId !== undefined
          ? new ProfileClient(client, {
              id,
              companyId,
              role,
              mustChangePassword: !!restricted,
            })
          : null,
      [client, id, companyId, role, restricted],
    );
  if (!user || user.mustChangePassword || !adapter)
    return (
      <Page title="Profile" description="Sign in to manage your account.">
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return <ProfilePage key={user.id + ":" + user.companyId} client={adapter} />;
}
