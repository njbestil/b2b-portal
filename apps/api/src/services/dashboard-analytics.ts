import {
  addDecimals,
  compareDecimals,
  submissionDecimal,
} from "./submission-decimal.js";
import { historyStatuses } from "./order-history-filters.js";
import { statusId } from "./account-status.js";

export interface ActivityGroup {
  day: string;
  companyId: string;
  companyName: string;
  status: string;
  count: number;
  amount: string | null;
  currency: string | null;
}
export interface Operations {
  unassigned: number | null;
  cancellations: number | null;
  oldestCancellation?: {
    id: string;
    companyId: string;
    createdAt: string;
  } | null;
  failed: number;
  retrying: number;
  oldestFailure: string | null;
  oldestApplication: string | null;
  oldestConfirmation: string | null;
  lastSync: string | null;
}
export interface ActivityFilter {
  from: string;
  to: string;
  status: string | null;
  offset: number;
  limit?: number;
}
export function dubaiDay(time: number) {
  return new Date(time + 14400000).toISOString().slice(0, 10);
}
const dayMs = 86400000;
function bucket() {
  return { count: 0, amount: submissionDecimal("0"), complete: true };
}
function accumulate(target: ReturnType<typeof bucket>, group: ActivityGroup) {
  target.count += group.count;
  if (group.amount === null || !group.currency) target.complete = false;
  else
    target.amount = addDecimals(target.amount, submissionDecimal(group.amount));
}
function amount(target: ReturnType<typeof bucket>) {
  if (!target.complete) return null;
  const { coefficient, scale } = target.amount;
  const digits = coefficient.toString().padStart(scale + 1, "0");
  return scale ? digits.slice(0, -scale) + "." + digits.slice(-scale) : digits;
}
export function analytics(
  groups: ActivityGroup[],
  observedAt: string,
  operations: Operations,
) {
  const today = Date.parse(dubaiDay(Date.parse(observedAt)));
  const periods = [7, 30, 90].map((days) => {
    const daily = Array.from({ length: days }, (_, i) => ({
      ...bucket(),
      day: new Date(today - (days - 1 - i) * dayMs).toISOString().slice(0, 10),
    }));
    const current = bucket(),
      previous = bucket(),
      currencies = new Set<string>(),
      previousCurrencies = new Set<string>();
    const customers = new Map<
      string,
      ReturnType<typeof bucket> & { id: string; name: string }
    >();
    const statuses = new Map<string, number>();
    for (const group of groups) {
      const age = (today - Date.parse(group.day)) / dayMs;
      if (age < 0 || age >= days * 2) continue;
      if (
        !Number.isInteger(age) ||
        !historyStatuses.some((s) => s === group.status) ||
        !Number.isSafeInteger(group.count) ||
        group.count < 1
      )
        throw new Error("Invalid order group");
      if (age >= days) {
        if (group.currency) previousCurrencies.add(group.currency);
        accumulate(previous, group);
        continue;
      }
      if (group.currency) currencies.add(group.currency);
      accumulate(current, group);
      accumulate(daily[days - age - 1]!, group);
      statuses.set(
        group.status,
        (statuses.get(group.status) ?? 0) + group.count,
      );
      const customer = customers.get(group.companyId) ?? {
        ...bucket(),
        id: statusId(group.companyId),
        name: group.companyName,
      };
      accumulate(customer, group);
      customers.set(group.companyId, customer);
    }
    const currency = currencies.size === 1 ? [...currencies][0]! : null;
    const ranked = [...customers.values()].sort(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    );
    const project = (c: (typeof ranked)[number]) => ({
      id: c.id,
      name: c.name,
      count: c.count,
      amount: currency ? amount(c) : null,
    });
    const byCount = ranked.slice(0, 5).map(project);
    const byValue =
      currency && current.complete
        ? ranked
            .sort((a, b) => compareDecimals(b.amount, a.amount))
            .slice(0, 5)
            .map(project)
        : [];
    return {
      days,
      currency,
      count: current.count,
      amount: currency ? amount(current) : null,
      previousCount: previous.count,
      previousAmount:
        currency && [...previousCurrencies].every((c) => c === currency)
          ? amount(previous)
          : null,
      daily: daily.map((d) => ({
        day: d.day,
        count: d.count,
        amount: currency ? amount(d) : null,
      })),
      statuses: historyStatuses.map((status) => ({
        status,
        count: statuses.get(status) ?? 0,
      })),
      byCount,
      byValue,
    };
  });
  return { periods, operations };
}
