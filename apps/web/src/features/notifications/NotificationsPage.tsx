import { Pagination } from "../../shared/Pagination";
import { useCallback, useMemo, useState } from "react";
import { Link } from "react-router";
import { Page } from "../../shell/pages";
import { Button, Badge, RefreshButton, FilterActions } from "../../shared/ui";
import { useRemote, RemoteFailure } from "../../shared/remote-ui";
import { useAuth } from "../authentication/AuthContext";
import { NotificationClient, type Notice, type NoticeState } from "./api";
import "./notifications.css";
export function NotificationCard({
  entry,
  busy,
  onMark,
}: {
  entry: Notice;
  busy: boolean;
  onMark: () => void;
}) {
  return (
    <li className="notification-card" data-read={entry.readAt !== null}>
      <div>
        <Badge tone={entry.readAt === null ? "warning" : "neutral"}>
          {entry.readAt === null ? "Unread" : "Read"}
        </Badge>
        <h2>{entry.title}</h2>
        <p>{entry.message}</p>
        <time dateTime={entry.createdAt}>
          {new Date(entry.createdAt).toLocaleString("en-AE")}
        </time>
      </div>
      <div className="notification-actions">
        {entry.href && <Link to={entry.href}>{entry.targetLabel}</Link>}
        <Button variant="secondary" unavailable={busy} onClick={onMark}>
          {entry.readAt === null ? "Mark as read" : "Mark as unread"}
          <span className="visually-hidden">: {entry.title}</span>
        </Button>
      </div>
    </li>
  );
}
function NotificationsPage({ client }: { client: NotificationClient }) {
  const [pending, setPending] = useState<NoticeState>("all"),
    [filter, setFilter] = useState<NoticeState>("all"),
    [offset, setOffset] = useState(0),
    read = useCallback(
      (s: AbortSignal) => client.list(filter, offset, s),
      [client, filter, offset],
    ),
    { state, model, reload } = useRemote(read);
  const busy = state.busy || state.needsReload;
  async function mark(id: string | null, isRead: boolean) {
    await model.write(async (_data, signal) => {
      await client.mark(id, isRead, signal);
      return client.list(filter, offset, signal);
    });
  }
  return (
    <Page
      title="Notifications"
      eyebrow="In-app updates"
      description="Important account, order and service updates."
      actions={
        <>
          <Button
            variant="secondary"
            unavailable={busy || !state.data?.unread}
            onClick={() => void mark(null, true)}
          >
            Mark all as read
          </Button>
          <RefreshButton
            variant="secondary"
            unavailable={state.busy}
            onClick={reload}
            label="Refresh notifications"
          />
        </>
      }
    >
      <div className="notification-toolbar">
        <form
          className="inline-filters"
          onSubmit={(e) => {
            e.preventDefault();
            setFilter(pending);
            setOffset(0);
          }}
        >
          <label className="field">
            Show notifications
            <select
              value={pending}
              disabled={state.busy}
              onChange={(e) => {
                setPending(e.target.value as NoticeState);
              }}
            >
              <option value="all">All notifications</option>
              <option value="unread">Unread</option>
              <option value="read">Read</option>
            </select>
          </label>
          <FilterActions
            busy={state.busy}
            clear={() => {
              setPending("all");
              setFilter("all");
              setOffset(0);
            }}
          />
        </form>
      </div>
      <p role="status">
        {state.busy
          ? "Loading or updating notifications…"
          : state.data
            ? `${state.data.unread} unread · ${state.data.total} matching notifications`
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
      {state.needsReload && (
        <p>Reload the latest notifications before changing read state again.</p>
      )}
      {state.data && (
        <>
          <article className="panel notification-panel">
            <ul className="notification-list">
              {state.data.items.map((entry) => (
                <NotificationCard
                  key={entry.id}
                  entry={entry}
                  busy={busy}
                  onMark={() => void mark(entry.id, entry.readAt === null)}
                />
              ))}
            </ul>
            {!state.data.items.length && (
              <p className="empty-state">
                No notifications match on this page.
              </p>
            )}
          </article>
          <Pagination
            label="Notification pages"
            offset={offset}
            total={state.data.total}
            onPageChange={setOffset}
            busy={state.busy}
          />
        </>
      )}
    </Page>
  );
}
export function NotificationsEntry() {
  const { user, client } = useAuth(),
    adapter = useMemo(
      () => (user ? new NotificationClient(client, user) : null),
      [client, user],
    );
  if (!user || user.mustChangePassword || !adapter)
    return (
      <Page
        title="Notifications"
        description="Sign in to view your notifications."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return <NotificationsPage key={user.id} client={adapter} />;
}
