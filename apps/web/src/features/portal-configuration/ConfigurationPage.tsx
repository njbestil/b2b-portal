import { useCallback, useId, useMemo } from "react";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import { Badge, RefreshButton } from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { useAuth } from "../authentication/AuthContext";
import { ConfigurationClient, type Configuration } from "./api";
import "./configuration.css";
export function ConfigurationCards({ data }: { data: Configuration }) {
  const id = useId(),
    health = data.health;
  const state =
    health.storage.status !== "up" ||
    (health.storage.provider === "postgresql" &&
      health.database.status !== "up")
      ? "Attention required"
      : health.erp.status === "unconfigured"
        ? "ERP not configured"
        : health.erp.status === "up"
          ? "Dependencies available"
          : "Attention required";
  return (
    <section aria-labelledby={id}>
      <h2 id={id}>Current portal policies</h2>
      <div className="portal-configuration-grid">
        <article className="panel portal-configuration-card">
          <Badge tone="info">Order policy</Badge>
          <h3>Order cancellation reasons</h3>
          <strong>Required free text</strong>
          <p>
            Customers and assigned Sales provide a reason of up to{" "}
            {data.cancellation.maximumCharacters} characters.
          </p>
          <details>
            <summary>View reason policy</summary>
            <p>
              There is no fixed list of cancellation reasons. Requests still
              follow the existing account, order and ERP decision rules.
            </p>
          </details>
        </article>
        <article className="panel portal-configuration-card">
          <Badge tone="info">Application policy</Badge>
          <h3>Business categories</h3>
          <strong>Not collected</strong>
          <p>
            Current applications collect business and contact details. No
            category list is configured for application review.
          </p>
          <Link to="/customer-applications">Review business applications</Link>
        </article>
        <article className="panel portal-configuration-card">
          <Badge tone="info">In-app delivery</Badge>
          <h3>Notification definitions</h3>
          <strong>
            {data.notifications.definitions.length} built-in messages
          </strong>
          <p>
            These reviewed messages support account, order and integration
            updates. Message authoring and email delivery are unavailable here.
          </p>
          <details>
            <summary>View in-app messages</summary>
            {data.notifications.definitions.length ? (
              <ul className="portal-configuration-definitions">
                {data.notifications.definitions.map((d) => (
                  <li key={d.type}>
                    <strong>{d.title}</strong>
                    <p>{d.message}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No built-in messages were reported.</p>
            )}
          </details>
        </article>
        <article className="panel portal-configuration-card">
          <Badge
            tone={state === "Dependencies available" ? "success" : "warning"}
          >
            Observed service health
          </Badge>
          <h3>Portal service status</h3>
          <strong>{state}</strong>
          <dl>
            <div>
              <dt>Selected storage</dt>
              <dd>
                {health.storage.provider} · {health.storage.status}
              </dd>
            </div>
            <div>
              <dt>PostgreSQL</dt>
              <dd>{health.database.status.replaceAll("_", " ")}</dd>
            </div>
            <div>
              <dt>ERP</dt>
              <dd>
                {health.erp.provider ?? "Not configured"} · {health.erp.status}
              </dd>
            </div>
          </dl>
          <Link to="/operations/diagnostics">Open system diagnostics</Link>
        </article>
      </div>
      <p className="scope-note">
        These policies are read-only. Health describes observed dependency
        availability; it does not confirm an order, change the storage provider
        or override account access.
      </p>
    </section>
  );
}
function ConfigurationPage({ client }: { client: ConfigurationClient }) {
  const read = useCallback((s: AbortSignal) => client.read(s), [client]),
    { state, reload } = useRemote(read);
  return (
    <Page
      title="Configuration"
      eyebrow="Portal-owned reference data"
      description="Review current portal policies and observed service health."
      actions={
        <RefreshButton
          variant="secondary"
          unavailable={state.busy}
          onClick={reload}
          label="Refresh configuration"
        />
      }
    >
      <div className="portal-configuration-toolbar">
        <Badge>Internal Admin only</Badge>
      </div>
      <p role="status">
        {state.busy ? (
          "Loading current configuration…"
        ) : state.data ? (
          <>
            Last checked{" "}
            <time dateTime={state.data.observedAt}>
              {new Date(state.data.observedAt).toLocaleString("en-AE", {
                timeZone: "Asia/Dubai",
              })}
            </time>{" "}
            (Dubai)
          </>
        ) : (
          ""
        )}
      </p>
      <div role="alert">
        {state.error && <RemoteFailure error={state.error} reload={reload} />}
      </div>
      {state.data && <ConfigurationCards data={state.data} />}
    </Page>
  );
}
export function ConfigurationEntry() {
  const { user, client } = useAuth(),
    adapter = useMemo(
      () => (user ? new ConfigurationClient(client, user) : null),
      [user, client],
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
        title="Configuration"
        description="Sign in with a normal Internal Admin account to review portal configuration."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return <ConfigurationPage key={user.id} client={adapter} />;
}
