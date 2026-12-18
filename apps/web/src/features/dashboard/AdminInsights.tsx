import { useState } from "react";
import { Link } from "react-router";
import type { Analytics, Period } from "./analytics";
import { dashboardOrderLink, statusNames, type DashboardData } from "./api";
import type { Diagnostics } from "../admin-operations/api";
import { Icon } from "../../shared/Icon";
import "./insights.css";

export function activityLink(from: string, to = from, status?: string) {
  const params = new URLSearchParams({ from, to });
  if (status) params.set("status", status);
  return "/orders?" + params;
}
const dateLabel = new Intl.DateTimeFormat("en-GB", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const label = (day: string) => dateLabel.format(new Date(day));
function money(currency: string | null, amount: string | null) {
  if (!currency || amount === null) return "Unavailable";
  const [whole, decimal = ""] = amount.split(".");
  return (
    currency +
    " " +
    BigInt(whole!).toLocaleString("en-AE") +
    "." +
    decimal.replace(/0+$/, "").padEnd(2, "0")
  );
}
function periodChange(current: number, previous: number) {
  if (!previous) return current ? "No prior activity" : "No change";
  const diff = ((current - previous) / previous) * 100;
  return (
    (diff > 0 ? "+" : "") +
    diff.toLocaleString("en-AE", { maximumFractionDigits: 1 }) +
    "%"
  );
}
function MetricSwitch({
  value,
  onChange,
}: {
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <div className="insight-toggle">
      {["Orders", "Value"].map((title, i) => (
        <button
          type="button"
          key={title}
          aria-pressed={value === (i === 1)}
          onClick={() => onChange(i === 1)}
        >
          {title}
        </button>
      ))}
    </div>
  );
}
export function Performance({
  period,
  select,
}: {
  period: Period;
  select: (days: number) => void;
}) {
  const [value, setValue] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const points = period.daily;
  const first = points[0]!,
    last = points[points.length - 1]!;
  const active = points.find((d) => d.day === selected);
  const maximum = Math.max(
    0,
    ...points.map((d) => (value ? Number(d.amount) : d.count)),
  );
  const missing = value && period.count > 0 && period.amount === null;
  const previous = value ? period.previousAmount : period.previousCount;
  const current = value ? Number(period.amount) : period.count;
  const format = (d: typeof first) =>
    value && period.count > 0
      ? money(period.currency, d.amount)
      : d.count.toLocaleString() + " orders";
  return (
    <section className="panel insight performance">
      <div className="insight-head">
        <div>
          <p className="eyebrow">Order performance</p>
          <h2>
            {missing
              ? "Order value unavailable"
              : value && period.count
                ? money(period.currency, period.amount)
                : period.count.toLocaleString() + " orders"}
          </h2>
        </div>
        <div className="insight-controls">
          <MetricSwitch value={value} onChange={setValue} />
          <div className="insight-toggle">
            {[7, 30, 90].map((days) => (
              <button
                type="button"
                key={days}
                aria-pressed={days === period.days}
                onClick={() => select(days)}
              >
                {days}D
              </button>
            ))}
          </div>
        </div>
      </div>
      <p className="insight-note">
        {label(first.day)} – {label(last.day)} · Dubai · Non-draft orders
        {!missing &&
          previous !== null &&
          " · " +
            periodChange(current, Number(previous)) +
            " vs previous " +
            period.days +
            " days"}
      </p>
      {missing ? (
        <p className="insight-empty">
          A complete total in one currency is unavailable for this period.
        </p>
      ) : (
        <>
          <div className="chart-readout" aria-live="polite">
            {active
              ? label(active.day) + " · " + format(active)
              : "Daily " + (value ? "order value" : "order count")}
            {period.count > 0 && (
              <span>
                Peak ·{" "}
                {format(
                  points.find(
                    (d) => (value ? Number(d.amount) : d.count) === maximum,
                  )!,
                )}
              </span>
            )}
          </div>
          <div className="chart-scroll">
            <div
              className="chart-plot"
              style={{ minWidth: points.length * 10 }}
            >
              {points.map((d, i) => {
                const n = value ? Number(d.amount) : d.count;
                const title = label(d.day) + " · " + format(d);
                return (
                  <Link
                    key={d.day}
                    to={activityLink(d.day)}
                    title={title}
                    aria-label={title}
                    onMouseEnter={() => setSelected(d.day)}
                    onMouseLeave={() => setSelected(null)}
                    onFocus={() => setSelected(d.day)}
                    onBlur={() => setSelected(null)}
                  >
                    <span
                      style={{
                        height:
                          (n ? Math.max(2, (n / maximum) * 100) : 0) + "%",
                      }}
                    />
                    {i % Math.ceil(period.days / 6) === 0 && (
                      <small>{label(d.day)}</small>
                    )}
                  </Link>
                );
              })}
            </div>
          </div>
        </>
      )}
    </section>
  );
}
const colors = [
  "#b97717",
  "#528cc2",
  "#288570",
  "#8260b2",
  "#146058",
  "#c85d56",
  "#93475c",
];
export function Distribution({ period }: { period: Period }) {
  const segments = period.statuses.map(({ count }, i) => {
    const preceding = period.statuses
      .slice(0, i)
      .reduce((sum, item) => sum + item.count, 0);
    const start = (preceding / Math.max(period.count, 1)) * 100;
    const end = ((preceding + count) / Math.max(period.count, 1)) * 100;
    return colors[i] + " " + start + "% " + end + "%";
  });
  return (
    <section className="panel insight">
      <h2>Order status</h2>
      <p className="insight-note">Last {period.days} days</p>
      <div className="status-breakdown">
        <div
          className="status-ring"
          style={{
            background: period.count
              ? "conic-gradient(" + segments.join(",") + ")"
              : "var(--border)",
          }}
        >
          <strong>{period.count.toLocaleString()}</strong>
        </div>
        <div>
          {period.statuses.map(({ status, count }, i) => (
            <Link
              key={status}
              className="insight-row"
              to={activityLink(
                period.daily[0]!.day,
                period.daily[period.days - 1]!.day,
                status,
              )}
            >
              <i style={{ background: colors[i] }} />
              {statusNames[status]}
              <strong>
                {count}
                {period.count > 0 &&
                  " · " + Math.round((count / period.count) * 100) + "%"}
              </strong>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
export function Customers({ period }: { period: Period }) {
  const [value, setValue] = useState(true);
  const rows = value ? period.byValue : period.byCount;
  const size = (row: (typeof rows)[number]) =>
    value ? Number(row.amount) : row.count;
  return (
    <section className="panel insight">
      <div className="insight-head">
        <h2>Top customers</h2>
        <MetricSwitch value={value} onChange={setValue} />
      </div>
      <p className="insight-note">Last {period.days} days</p>
      {period.count === 0 ? (
        <div
          className="ranking-empty"
          role="img"
          aria-label="No customers to rank"
        >
          {Array.from({ length: 5 }, (_, index) => (
            <span key={index} className="rank-track" />
          ))}
        </div>
      ) : (
        !rows.length && (
          <p className="insight-empty">
            Complete values unavailable. Select Orders to rank by count.
          </p>
        )
      )}
      {rows.map((row) => (
        <Link
          key={row.id}
          className="ranking"
          to={"/orders?companyId=" + row.id}
        >
          <span className="insight-row">
            {row.name}
            <strong>
              {value ? money(period.currency, row.amount) : row.count}
            </strong>
          </span>
          <span className="rank-track">
            <span
              style={{ width: (size(row) / (size(rows[0]!) || 1)) * 100 + "%" }}
            />
          </span>
        </Link>
      ))}
    </section>
  );
}
export function age(since: string | null, now: string) {
  if (!since) return "";
  const minutes = Math.max(
    0,
    Math.floor((Date.parse(now) - Date.parse(since)) / 60000),
  );
  if (minutes < 60) return minutes + "m";
  if (minutes < 1440) return Math.floor(minutes / 60) + "h";
  return Math.floor(minutes / 1440) + "d";
}
export function Actions({
  data,
  analytics,
  health,
}: {
  data: DashboardData;
  analytics: Analytics;
  health?: Diagnostics;
}) {
  const ops = analytics.operations;
  const actions = [
    {
      title: "ERP connection unavailable",
      count: health && health.erp.status !== "up" ? 1 : 0,
      to: "/configuration",
      detail: "Check service health",
    },
    {
      title: "Failed ERP orders",
      count: ops.failed,
      to: "/erp-integrations?status=FAILED",
      detail: ops.oldestFailure
        ? "Oldest order · " + age(ops.oldestFailure, data.observedAt)
        : "",
    },
    {
      title: "Applications awaiting review",
      count:
        data.cardDetails?.applicationsRequiringReview ??
        data.metrics.find((m) => m.key === "pendingCompanies")?.value,
      to: "/customer-applications",
      detail: ops.oldestApplication
        ? "Waiting " + age(ops.oldestApplication, data.observedAt)
        : "",
    },
    {
      title: "Pending cancellations",
      count: ops.cancellations,
      to: ops.oldestCancellation
        ? dashboardOrderLink("INTERNAL_ADMIN", ops.oldestCancellation)
        : "/orders",
      detail: ops.oldestCancellation
        ? "Oldest request · " +
          age(ops.oldestCancellation.createdAt, data.observedAt)
        : "Review order records",
    },
    {
      title: "Unassigned customers",
      count: ops.unassigned,
      to: "/customers?filter=unassigned",
      detail: "Assign a sales contact",
    },
    {
      title: "Awaiting confirmation",
      count: data.tradeMetrics?.find((m) => m.key === "awaitingConfirmation")
        ?.value,
      to: data.attention[0]
        ? dashboardOrderLink("INTERNAL_ADMIN", data.attention[0])
        : "/orders",
      detail: ops.oldestConfirmation
        ? "Oldest order · " + age(ops.oldestConfirmation, data.observedAt)
        : "",
    },
  ].filter((a) => a.count);
  return (
    <section className="panel insight">
      <p className="eyebrow">Requires attention</p>
      <h2>Action centre</h2>
      {!actions.length && (
        <p className="insight-empty">
          {ops.unassigned === null || ops.cancellations === null || !health
            ? "No actions in the available checks."
            : "You’re all caught up."}
        </p>
      )}
      {actions.map((a) => (
        <Link className="insight-row action-line" key={a.title} to={a.to}>
          <b>{a.count}</b>
          <span>
            {a.title}
            <small>{a.detail}</small>
          </span>
          <Icon name="arrow" />
        </Link>
      ))}
    </section>
  );
}
export function Health({
  ops,
  health,
}: {
  ops: Analytics["operations"];
  health?: Diagnostics;
}) {
  const rows = [
    ["Portal API", "Operational"],
    [
      health?.storage.provider === "json" ? "JSON storage" : "PostgreSQL",
      health?.storage.provider === "json"
        ? health.storage.status
        : health?.database.status,
    ],
    ["ERP connection", health?.erp.status],
    [
      "Latest product sync",
      ops.lastSync
        ? new Date(ops.lastSync).toLocaleString("en-AE", {
            timeZone: "Asia/Dubai",
          })
        : null,
    ],
    ["Failed orders", String(ops.failed)],
    ["Retrying orders", String(ops.retrying)],
  ];
  return (
    <section className="panel insight">
      <div className="insight-head">
        <h2>System health</h2>
        <Link to="/configuration">Details</Link>
      </div>
      {rows.map(([key, value]) => (
        <div className="insight-row health-line" key={key}>
          {key}
          <strong>
            {value === "up"
              ? "Connected"
              : (value?.replaceAll("_", " ") ?? "Unavailable")}
          </strong>
        </div>
      ))}
    </section>
  );
}
