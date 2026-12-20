import { findings } from "../order-drafts/api";
export function canReorder(status: string) {
  return [
    "SUBMITTED",
    "CONFIRMED",
    "FULFILLING",
    "DELIVERED",
    "CANCELLED",
  ].includes(status);
}
export function reorderNotices(data: Record<string, unknown>) {
  const messages = new Set<string>();
  const items = Array.isArray(data.items) ? data.items : [];
  if (Array.isArray(data.issues))
    for (const issue of data.issues) {
      const index = items.findIndex(
        (item) => item?.id && item.id === issue?.itemId,
      );
      const message =
        typeof issue?.code === "string" && Object.hasOwn(findings, issue.code)
          ? findings[issue.code as keyof typeof findings]
          : "Review the current ordering requirements.";
      messages.add((index >= 0 ? "Line " + (index + 1) + ": " : "") + message);
    }
  if (
    Array.isArray(data.prices) &&
    data.prices.some((p) => p?.changed === true)
  )
    messages.add(
      "Prices have changed. Review current prices before continuing.",
    );
  if (
    (data.draft as { deliveryAddressId?: unknown })?.deliveryAddressId === null
  )
    messages.add(findings.ADDRESS_UNAVAILABLE);
  return [...messages];
}
