import type { AuthorizedActor } from "./authorization.js";

export const orderSources = [
  "PORTAL",
  "PHONE",
  "WHATSAPP",
  "EMAIL",
  "WALK_IN",
  "PURCHASE_ORDER",
  "INTERNAL",
  "OTHER",
] as const;
type OrderSource = (typeof orderSources)[number];
export class OrderOriginError extends Error {
  constructor() {
    super("Invalid order origin.");
  }
}
function optional(value: unknown, limit: number) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value))
    throw new OrderOriginError();
  const clean = value.trim();
  if (Array.from(clean).length > limit) throw new OrderOriginError();
  return clean || null;
}
// Supply the authenticated role, never a role from the request payload.
// This parser neither grants order access nor authorizes submission.
export function parseOrderOrigin(
  role: AuthorizedActor["role"],
  input: unknown,
) {
  if (
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.getPrototypeOf(input) !== Object.prototype
  )
    throw new OrderOriginError();
  const data = input as Record<string, unknown>;
  const customer = role === "CUSTOMER_USER" || role === "CUSTOMER_ADMIN";
  if (!customer && role !== "INTERNAL_ADMIN" && role !== "SALES_STAFF")
    throw new OrderOriginError();
  const fields = customer
    ? ["poReference"]
    : ["source", "poReference", "internalRemarks"];
  if (Object.keys(data).some((k) => !fields.includes(k)))
    throw new OrderOriginError();
  const poReference = optional(data.poReference, 100);
  if (customer)
    return { source: "PORTAL" as const, poReference, internalRemarks: null };
  const source = orderSources.find((s) => s === data.source);
  const internalRemarks = optional(data.internalRemarks, 1000);
  if (
    !source ||
    source === "PORTAL" ||
    (source === "OTHER" && !internalRemarks)
  )
    throw new OrderOriginError();
  return { source, poReference, internalRemarks } satisfies {
    source: OrderSource;
    poReference: string | null;
    internalRemarks: string | null;
  };
}
