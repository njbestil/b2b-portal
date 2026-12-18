import {
  entityId,
  object,
  RemoteError,
  safeText,
  timestamp,
} from "../../shared/remote";
import { historyStatuses } from "../order-history/api";
function invalid(): never {
  throw new RemoteError("unavailable");
}
export function checkedCount(v: unknown) {
  return typeof v === "number" && Number.isSafeInteger(v) && v >= 0
    ? v
    : invalid();
}
function amount(v: unknown) {
  if (v === null) return null;
  return typeof v === "string" &&
    v.length <= 256 &&
    /^(0|[1-9]\d*)(\.\d+)?$/.test(v)
    ? v
    : invalid();
}
function ranked(rows: unknown) {
  if (!Array.isArray(rows) || rows.length > 5) invalid();
  return rows.map((row) => {
    if (!object(row) || !entityId(row.id) || !safeText(row.name, 256))
      invalid();
    return {
      id: row.id,
      name: row.name,
      count: checkedCount(row.count),
      amount: amount(row.amount),
    };
  });
}
function period(value: unknown, index: number) {
  const days = [7, 30, 90][index]!;
  if (
    !object(value) ||
    value.days !== days ||
    !Array.isArray(value.daily) ||
    value.daily.length !== days ||
    !Array.isArray(value.statuses) ||
    value.statuses.length !== historyStatuses.length
  )
    invalid();
  const currency = value.currency;
  if (
    currency !== null &&
    (typeof currency !== "string" || !/^[A-Z]{3}$/.test(currency))
  )
    invalid();
  const daily = value.daily.map((row) => {
    if (
      !object(row) ||
      typeof row.day !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
      !Number.isFinite(Date.parse(row.day))
    )
      invalid();
    return {
      day: row.day,
      count: checkedCount(row.count),
      amount: amount(row.amount),
    };
  });
  const statuses = value.statuses.map((row, i) => {
    if (!object(row) || row.status !== historyStatuses[i]) invalid();
    return { status: historyStatuses[i]!, count: checkedCount(row.count) };
  });
  const count = checkedCount(value.count);
  if (
    daily.reduce((sum, d) => sum + d.count, 0) !== count ||
    statuses.reduce((sum, d) => sum + d.count, 0) !== count
  )
    invalid();
  return {
    days,
    daily,
    count,
    statuses,
    currency,
    amount: amount(value.amount),
    previousCount: checkedCount(value.previousCount),
    previousAmount: amount(value.previousAmount),
    byCount: ranked(value.byCount),
    byValue: ranked(value.byValue),
  };
}
function cancellationRecord(value: unknown) {
  if (value == null) return null;
  if (
    !object(value) ||
    !entityId(value.id) ||
    !entityId(value.companyId) ||
    !timestamp(value.createdAt)
  )
    invalid();
  return {
    id: value.id,
    companyId: value.companyId,
    createdAt: value.createdAt,
  };
}
export function readAnalytics(value: unknown) {
  if (value == null) return null;
  if (
    !object(value) ||
    !Array.isArray(value.periods) ||
    value.periods.length !== 3 ||
    !object(value.operations)
  )
    invalid();
  const ops = value.operations;
  const date = (v: unknown) => (v === null || timestamp(v) ? v : invalid());
  return {
    periods: value.periods.map(period),
    operations: {
      oldestCancellation: cancellationRecord(ops.oldestCancellation),
      failed: checkedCount(ops.failed),
      retrying: checkedCount(ops.retrying),
      cancellations:
        ops.cancellations === null ? null : checkedCount(ops.cancellations),
      unassigned: ops.unassigned === null ? null : checkedCount(ops.unassigned),
      oldestApplication: date(ops.oldestApplication),
      oldestFailure: date(ops.oldestFailure),
      oldestConfirmation: date(ops.oldestConfirmation),
      lastSync: date(ops.lastSync),
    },
  };
}
export type Analytics = NonNullable<ReturnType<typeof readAnalytics>>;
export type Period = Analytics["periods"][number];
