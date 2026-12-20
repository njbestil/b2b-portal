import type { DraftActor } from "./order-drafts.js";
export type ConfirmationActor = DraftActor & {
  readonly role: "SALES_STAFF" | "INTERNAL_ADMIN";
};
export interface PendingConfirmation {
  readonly id: string;
  readonly companyId: string;
  readonly orderId: string;
  readonly customerUserId: string;
  readonly status: "PENDING";
  readonly createdAt: string;
  readonly fingerprint: string;
}
export type StoredConfirmation =
  | PendingConfirmation
  | (Omit<PendingConfirmation, "status"> & {
      readonly status: "CONFIRMED" | "REJECTED";
      readonly decidedByUserId: string;
      readonly decidedAt: string;
      readonly reason: string | null;
    });
export interface ConfirmationRequests {
  revise(
    actor: ConfirmationActor,
    id: string,
    confirmationId: string,
  ): Promise<string>;
  request(
    actor: ConfirmationActor,
    orderId: string,
    version: string,
    customerUserId: string,
    key: string,
  ): Promise<PendingConfirmation>;
  find(
    actor: ConfirmationActor,
    orderId: string,
  ): Promise<StoredConfirmation | null>;
}
