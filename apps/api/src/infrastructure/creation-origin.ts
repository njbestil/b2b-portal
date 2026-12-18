import { parseOrderOrigin } from "../services/order-origin.js";
import type { DraftActor } from "../repositories/order-drafts.js";
import { canonicalDraft } from "./order-draft-state.js";

export type OriginInput = ReturnType<typeof parseOrderOrigin>;
export function creationOrigin(
  actor: DraftActor,
  id: string,
  time: string,
  address: string | null,
  input: OriginInput,
) {
  const draft = canonicalDraft({
    id,
    createdByUserId: actor.userId,
    companyId: actor.companyId,
    orderNumber: null,
    createdAt: time,
    updatedAt: time,
    status: "DRAFT",
    integrationStatus: "NOT_SENT",
    deliveryAddressId: address,
  });
  return {
    ...input,
    actorRole: actor.role,
    actorId: actor.userId,
    companyId: actor.companyId,
    orderId: id,
    createdAt: time,
    version: draft.version,
  };
}
export type CreationOrigin = ReturnType<typeof creationOrigin>;
export function storedOrigin(
  value: unknown,
  order: Record<string, unknown>,
): CreationOrigin {
  const v = value as CreationOrigin;
  if (
    !v ||
    v.orderId !== order.id ||
    v.actorId !== order.createdByUserId ||
    v.companyId !== order.companyId ||
    v.createdAt !== order.createdAt ||
    typeof v.version !== "string" ||
    !/^draft-[a-f0-9]{64}$/.test(v.version)
  )
    throw Error("Invalid order origin");
  const input = parseOrderOrigin(
    v.actorRole,
    v.source === "PORTAL"
      ? { poReference: v.poReference }
      : {
          source: v.source,
          poReference: v.poReference,
          internalRemarks: v.internalRemarks,
        },
  );
  if (
    input.source !== v.source ||
    input.internalRemarks !== v.internalRemarks ||
    input.poReference !== v.poReference
  )
    throw Error("Invalid order origin");
  return {
    ...input,
    actorRole: v.actorRole,
    actorId: v.actorId,
    companyId: v.companyId,
    orderId: v.orderId,
    createdAt: v.createdAt,
    version: v.version,
  };
}
