import { Pagination } from "../../shared/Pagination";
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
import {
  Link,
  useOutletContext,
  useParams,
  useSearchParams,
  useNavigate,
} from "react-router";
import { useAuth } from "../authentication/AuthContext";
import { Page } from "../../shell/pages";
import { Badge, Button, RefreshButton } from "../../shared/ui";
import { RemoteFailure, useRemote } from "../../shared/remote-ui";
import {
  safeText,
  createApiTransport,
  type RemoteState,
} from "../../shared/remote";
import {
  ReviewClient,
  reviewHttpAdapter,
  type ReviewAdapter,
  type ReviewApplication,
} from "./api";
const labels = {
  companyName: "Legal / trade name",
  tradeLicenseReference: "Trade licence",
  businessEmail: "Business email",
  phone: "Phone",
  administratorName: "Proposed admin",
  administratorEmail: "Admin email",
  administratorMobile: "Admin mobile",
  billingAddress: "Billing address",
  deliveryAddress: "Delivery address",
  createdAt: "Submitted",
} as const;
export function ReviewDetail({
  state,
  reload,
  decide,
}: {
  state: RemoteState<ReviewApplication>;
  reload: () => void;
  decide: (decision: "approve" | "reject", reason: string) => void;
}) {
  const reasonId = useId(),
    summary = useRef<HTMLDivElement>(null),
    [invalid, setInvalid] = useState(false);
  useEffect(() => {
    if (invalid) summary.current?.focus();
  }, [invalid]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.busy || state.needsReload) return;
    const button = (event.nativeEvent as SubmitEvent).submitter;
    const decision =
      button instanceof HTMLButtonElement && button.value === "reject"
        ? "reject"
        : "approve";
    const reason = String(
      new FormData(event.currentTarget).get("reason") ?? "",
    );
    if (decision === "reject" && !safeText(reason.trim(), 1000)) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    decide(decision, reason);
  }
  const app = state.data;
  return (
    <article className="panel account-form-card">
      <p role="status">
        {state.busy
          ? "Loading or saving application…"
          : state.saved
            ? "Decision saved by the server."
            : ""}
      </p>
      {state.error && (
        <RemoteFailure
          error={state.error}
          mutation={state.needsReload}
          reload={reload}
        />
      )}
      {app && (
        <>
          <div className="panel-head">
            <h2>{app.companyName}</h2>
            <Badge
              tone={
                app.status === "PENDING"
                  ? "warning"
                  : app.status === "APPROVED"
                    ? "success"
                    : "danger"
              }
            >
              {app.status === "PENDING"
                ? "Pending review"
                : app.status === "APPROVED"
                  ? "Approved"
                  : "Rejected"}
            </Badge>
          </div>
          <dl className="account-review-grid">
            {Object.entries(labels).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{app[key as keyof typeof labels]}</dd>
              </div>
            ))}
          </dl>
          {app.status === "PENDING" ? (
            <form noValidate onSubmit={submit}>
              {invalid && (
                <div className="application-error" ref={summary} tabIndex={-1}>
                  <h3>Enter a rejection reason</h3>
                  <p>
                    Use a nonempty reason of at most 1,000 characters without
                    control characters.
                  </p>
                </div>
              )}
              <div className="field">
                <label htmlFor={reasonId}>
                  Rejection reason (required when rejecting)
                </label>
                <textarea
                  id={reasonId}
                  name="reason"
                  rows={3}
                  maxLength={1000}
                  disabled={state.busy}
                  aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? `${reasonId}-error` : undefined}
                />
                {invalid && (
                  <small id={`${reasonId}-error`}>
                    A valid reason is required to reject.
                  </small>
                )}
              </div>
              {state.needsReload && (
                <p>
                  Reload latest details before another decision. A previous
                  request may already be committed.
                </p>
              )}
              <div className="account-actions">
                <Button
                  type="submit"
                  variant="danger"
                  name="decision"
                  value="reject"
                >
                  Reject with reason
                </Button>
                <Button type="submit" name="decision" value="approve">
                  Approve application
                </Button>
              </div>
            </form>
          ) : (
            <div className="account-result">
              <h3>Recorded decision</h3>
              {app.rejectionReason && <p>Reason: {app.rejectionReason}</p>}
              <dl>
                <div>
                  <dt>Audit processing</dt>
                  <dd>{app.auditState}</dd>
                </div>
                <div>
                  <dt>In-app notification processing</dt>
                  <dd>{app.notificationState}</dd>
                </div>
              </dl>
              <p>
                Processing states are reported by the server. Unknown or pending
                does not mean a notification was delivered.
              </p>
            </div>
          )}
        </>
      )}
    </article>
  );
}
function Detail({
  client,
  companyId,
  refreshQueue,
}: {
  client: ReviewClient;
  companyId: string;
  refreshQueue: () => void;
}) {
  const read = useCallback(
    (signal: AbortSignal) => client.detail(companyId, signal),
    [client, companyId],
  );
  const { state, model, reload } = useRemote(read);
  return (
    <ReviewDetail
      state={state}
      reload={() => {
        reload();
        refreshQueue();
      }}
      decide={(decision, reason) => {
        void model
          .write((current, signal) =>
            client.decide(current, decision, reason, signal),
          )
          .then(() => refreshQueue());
      }}
    />
  );
}
function ReviewScreen({ adapter }: { adapter?: ReviewAdapter }) {
  const navigate = useNavigate();
  const client = useMemo(() => new ReviewClient(adapter), [adapter]),
    { companyId } = useParams(),
    [params, setParams] = useSearchParams();
  const raw = params.get("offset") ?? "0",
    offset =
      /^\d+$/.test(raw) && Number.isSafeInteger(Number(raw)) ? Number(raw) : -1;
  const read = useCallback(
    (signal: AbortSignal) => client.list(offset, signal),
    [client, offset],
  );
  const { state, reload } = useRemote(read),
    data = state.data;
  const publishTotal = useOutletContext<((total: number) => void) | null>();
  useEffect(() => {
    if (!state.busy) publishTotal?.(data?.total ?? 0);
  }, [publishTotal, data, state.busy]);
  return (
    <Page
      title="Application review"
      eyebrow="Customer onboarding"
      description="Verify submitted business details before approving access. Decisions and event processing are server controlled."
      actions={
        <RefreshButton
          label="Refresh applications"
          unavailable={state.busy}
          onClick={reload}
        />
      }
    >
      <div className="account-review-layout drawer-review-layout">
        {companyId && (
          <Drawer
            title="Application details"
            onClose={() =>
              navigate(
                {
                  pathname: "/customer-applications",
                  search: offset ? "?offset=" + offset : "",
                },
                { replace: true },
              )
            }
          >
            <Detail
              key={companyId}
              client={client}
              companyId={companyId}
              refreshQueue={reload}
            />
          </Drawer>
        )}
        <aside className="panel account-queue">
          <div className="account-queue-header">
            <h2>Review queue</h2>
            <div role="status">
              {state.busy
                ? "Loading applications…"
                : data && (
                    <Badge tone="info">
                      {data.total}{" "}
                      {data.total === 1 ? "application" : "applications"}
                    </Badge>
                  )}
            </div>
          </div>
          {state.error && <RemoteFailure error={state.error} reload={reload} />}
          {data?.total === 0 && <p>No applications to review.</p>}
          {data && (
            <>
              <ul>
                {data.items.map((app) => (
                  <li key={app.companyId}>
                    <Link
                      to={{
                        pathname: `/customer-applications/${app.companyId}`,
                        search: offset ? `?offset=${offset}` : "",
                      }}
                      aria-current={
                        companyId === app.companyId ? "page" : undefined
                      }
                    >
                      <strong>{app.companyName}</strong>
                      <span>
                        Submitted{" "}
                        <time dateTime={app.createdAt}>
                          {new Date(app.createdAt).toLocaleDateString("en-AE", {
                            dateStyle: "medium",
                            timeZone: "Asia/Dubai",
                          })}
                        </time>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              {data.total > 0 && data.items.length === 0 && (
                <p>No applications on this page.</p>
              )}
              <Pagination
                label="Application pages"
                offset={offset}
                total={data.total}
                onPageChange={(n) => setParams(n ? { offset: String(n) } : {})}
                maxOffset={Number.MAX_SAFE_INTEGER}
              />
            </>
          )}
        </aside>
      </div>
    </Page>
  );
}
export function useReviewAdapter(adapter?: ReviewAdapter) {
  const { user, client } = useAuth();
  const liveAdapter = useMemo(
    () =>
      reviewHttpAdapter(
        createApiTransport((path, init) => client.request(path, init)),
        {
          list: "/api/v1/admin/applications",
          detail: (id) => `/api/v1/admin/applications/${id}`,
          decision: (id) => `/api/v1/admin/applications/${id}/decision`,
        },
      ),
    [client],
  );
  return user?.role === "INTERNAL_ADMIN" && !user.mustChangePassword
    ? (adapter ?? liveAdapter)
    : undefined;
}
export function ApplicationReviewEntry({
  adapter,
}: {
  adapter?: ReviewAdapter;
}) {
  const { user } = useAuth();
  if (!user || user.mustChangePassword || user.role !== "INTERNAL_ADMIN")
    return (
      <Page
        title="Application review"
        eyebrow="Customer onboarding"
        description="Sign in with an authorized Internal Admin account to review applications."
      >
        <Link to="/login">Sign in</Link>
      </Page>
    );
  return <ReviewScreen key={user.id} adapter={adapter} />;
}
