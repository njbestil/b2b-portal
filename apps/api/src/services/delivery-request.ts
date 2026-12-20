import { DraftError } from "./order-drafts.js";
export type DeliveryRequest = { date?: string; instructions?: string };
export function deliveryRequest(raw: unknown, now?: Date): DeliveryRequest {
  if (
    !raw ||
    typeof raw !== "object" ||
    Array.isArray(raw) ||
    Object.keys(raw).some((k) => k !== "date" && k !== "instructions")
  )
    throw new DraftError("invalid_input");
  const { date, instructions } = raw as Record<string, unknown>;
  if (date !== undefined) {
    if (
      typeof date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(Date.parse(date)) ||
      new Date(date).toISOString().slice(0, 10) !== date ||
      (now &&
        date < new Date(now.getTime() + 4 * 3600000).toISOString().slice(0, 10))
    )
      throw new DraftError("invalid_input");
  }
  if (
    instructions !== undefined &&
    (typeof instructions !== "string" ||
      !instructions.trim() ||
      instructions.length > 500 ||
      Array.from(instructions).some((c) => {
        const n = c.codePointAt(0)!;
        return n < 32 || (n >= 127 && n <= 159) || (n >= 0xd800 && n <= 0xdfff);
      }))
  )
    throw new DraftError("invalid_input");
  if (!date && !instructions) throw new DraftError("invalid_input");
  return {
    ...(date ? { date } : {}),
    ...(instructions ? { instructions: instructions.trim() } : {}),
  };
}
