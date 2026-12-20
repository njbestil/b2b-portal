import type {
  NotificationContext,
  NotificationCursor,
  BusinessNotificationSource,
  NotificationSourceRecord,
} from "../repositories/business-notifications.js";
import type { NotificationInput } from "../repositories/notifications.js";
import { checkedNotification, NotificationError } from "./notifications.js";
const templates = {
  "application.approved": [
    "Application approved",
    "Your business application was approved. Sign in and complete the required password change.",
  ],
  "application.rejected": [
    "Application rejected",
    "Your business application was rejected. Review your application decision for details.",
  ],
  "user.created": [
    "Customer User created",
    "A Customer User account has been created. Sign in to review your account.",
  ],
  "order.confirmation_requested": [
    "Order requires confirmation",
    "An order prepared by Sales requires your confirmation. Review the saved order before deciding.",
  ],
  "order.customer_confirmed": [
    "Customer confirmed an order",
    "The customer confirmed the assisted order. Customer acceptance of current terms and submission remain separate.",
  ],
  "order.customer_rejected": [
    "Customer rejected an order",
    "The customer rejected the assisted order. Review the recorded decision.",
  ],
  "order.submitted": [
    "Order submitted",
    "The portal received your order. Follow its progress in order details.",
  ],
  "order.fulfilling": [
    "Fulfillment started",
    "Your order is being prepared for delivery.",
  ],
  "order.delivered": [
    "Order delivered",
    "Your order has been marked as delivered.",
  ],
  "order.confirmed": [
    "ERP order acknowledgement received",
    "ERP acknowledged this order. Check its current business and fulfillment status.",
  ],
  "order.cancellation_approved": [
    "Cancellation approved",
    "The cancellation request was approved. Check the current order status.",
  ],
  "order.cancellation_rejected": [
    "Cancellation rejected",
    "The cancellation request was rejected. Check the current order status.",
  ],
  "order.processing_delayed": [
    "Order processing delayed",
    "Your order remains submitted. Check its status and contact Sales before placing it again.",
  ],
} as const;
type Kind = keyof typeof templates;
/** Safe copies of the same curated definitions used by delivery; no authoring API. */
export function businessNotificationDefinitions() {
  return Object.entries(templates).map(([type, [title, message]]) => ({
    type,
    title,
    message,
  }));
}
export function curatedApplicationNotification(
  input: NotificationInput,
): NotificationInput {
  if (
    input.type !== "application.approved" &&
    input.type !== "application.rejected"
  )
    throw new NotificationError("invalid_record");
  const [title, message] = templates[input.type];
  return { ...input, title, message };
}
const uuid = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(v);
export function notificationCursor(
  value: NotificationCursor,
): NotificationCursor {
  if (
    !value ||
    ![0, 1, 2, 3, 4].includes(value.kind) ||
    !(value.after === null || uuid(value.after))
  )
    throw new NotificationError("invalid_record");
  return { kind: value.kind, after: value.after?.toLowerCase() ?? null };
}
export function referencedNotificationUsers(
  r: NotificationSourceRecord,
): string[] {
  return [
    ...new Set(
      r.kind === "application"
        ? [r.userId]
        : r.kind === "user"
          ? [r.userId, r.actorId]
          : r.kind === "confirmation"
            ? [r.creatorId, r.contactId]
            : r.kind === "order"
              ? [
                  r.creatorId,
                  ...(r.snapshot ? [r.snapshot.submittedBy.id] : []),
                ]
              : [
                  r.requesterId,
                  r.creatorId,
                  ...(r.snapshot ? [r.snapshot.submittedBy.id] : []),
                ],
    ),
  ];
}
export function businessNotificationRecords(
  context: NotificationContext,
  now: number,
  eventId: (key: string) => string,
) {
  const { record: r, company, users, primarySalesId } = context;
  if (
    !uuid(r.id) ||
    !uuid(r.companyId) ||
    !Number.isFinite(Date.parse(r.at)) ||
    !Number.isFinite(now)
  )
    throw new NotificationError("invalid_record");
  if (!company || company.id !== r.companyId) return [];
  if (
    users.some((u) => !uuid(u.id)) ||
    new Set(users.map((u) => u.id)).size !== users.length
  )
    throw new NotificationError("invalid_record");
  const customer = (id: string) =>
      users.some(
        (u) =>
          u.id === id &&
          u.companyId === r.companyId &&
          ["CUSTOMER_ADMIN", "CUSTOMER_USER"].includes(u.role) &&
          u.status === "ACTIVE",
      ),
    sales = (id: string) =>
      id === primarySalesId &&
      users.some(
        (u) =>
          u.id === id &&
          u.companyId === null &&
          u.role === "SALES_STAFF" &&
          u.status === "ACTIVE",
      );
  const events: ReturnType<typeof checkedNotification>[] = [];
  const add = (
    type: Kind,
    userId: string,
    identity: string,
    targetId: string,
    targetType: "company" | "user" | "order",
    at = r.at,
  ) => {
    const [title, message] = templates[type],
      input: NotificationInput = {
        userId,
        type,
        title,
        message,
        targetType,
        targetId,
      };
    events.push(
      checkedNotification({
        ...input,
        id: eventId(`${type}:${identity}:${userId}`),
        targetType,
        targetId,
        createdAt: new Date(at).toISOString(),
        readAt: null,
      }),
    );
  };
  if (r.kind === "application") {
    if (
      users.some(
        (u) =>
          u.id === r.userId &&
          u.companyId === r.companyId &&
          u.role === "CUSTOMER_ADMIN",
      )
    )
      add(
        r.status === "APPROVED"
          ? "application.approved"
          : "application.rejected",
        r.userId,
        r.id,
        r.companyId,
        "company",
      );
    return events;
  }
  if (company.status !== "ACTIVE") return [];
  if (r.kind === "user") {
    if (
      !users.some(
        (u) =>
          u.id === r.userId &&
          u.companyId === r.companyId &&
          u.role === "CUSTOMER_USER" &&
          u.status === "ACTIVE",
      )
    )
      return [];
    add("user.created", r.userId, r.id, r.userId, "user");
    if (
      r.actorId !== r.userId &&
      users.some(
        (u) =>
          u.id === r.actorId &&
          u.companyId === r.companyId &&
          u.role === "CUSTOMER_ADMIN" &&
          u.status === "ACTIVE",
      )
    )
      add("user.created", r.actorId, r.id, r.userId, "user");
  } else if (r.kind === "confirmation") {
    if (customer(r.contactId))
      add(
        "order.confirmation_requested",
        r.contactId,
        r.id,
        r.orderId,
        "order",
      );
    if (
      r.status !== "PENDING" &&
      r.decidedAt &&
      (sales(r.creatorId) ||
        users.some(
          (u) =>
            u.id === r.creatorId &&
            u.companyId === null &&
            u.role === "INTERNAL_ADMIN" &&
            u.status === "ACTIVE",
        ))
    )
      add(
        r.status === "CONFIRMED"
          ? "order.customer_confirmed"
          : "order.customer_rejected",
        r.creatorId,
        r.id,
        r.orderId,
        "order",
        r.decidedAt,
      );
  } else {
    const snapshot = r.snapshot;
    if (
      snapshot &&
      (snapshot.companyId !== r.companyId ||
        snapshot.orderId !== (r.kind === "order" ? r.id : r.orderId))
    )
      throw new NotificationError("invalid_record");
    const submitter =
      snapshot?.submittedBy.id ?? (customer(r.creatorId) ? r.creatorId : null);
    if (r.kind === "order") {
      if (
        !snapshot ||
        ![
          "SUBMITTED",
          "CONFIRMED",
          "FULFILLING",
          "DELIVERED",
          "CANCELLED",
        ].includes(r.status)
      )
        return [];
      // Company admins already receive their own transactional notice for Admin entry.
      const recipients = new Set<string>();
      if (
        submitter &&
        (customer(submitter) ||
          users.some(
            (u) =>
              u.id === submitter &&
              u.role === "INTERNAL_ADMIN" &&
              u.companyId === null &&
              u.status === "ACTIVE",
          ))
      )
        recipients.add(submitter);
      if (sales(r.creatorId)) recipients.add(r.creatorId);
      for (const recipient of recipients) {
        add(
          "order.submitted",
          recipient,
          r.id,
          r.id,
          "order",
          snapshot.submittedAt,
        );
        if (r.status === "FULFILLING" || r.status === "DELIVERED")
          add(
            r.status === "FULFILLING" ? "order.fulfilling" : "order.delivered",
            recipient,
            r.id,
            r.id,
            "order",
            new Date(now).toISOString(),
          );
      }
      if (r.erpReference) {
        for (const recipient of recipients)
          add(
            "order.confirmed",
            recipient,
            r.id,
            r.id,
            "order",
            new Date(now).toISOString(),
          );
      } else if (
        r.status === "SUBMITTED" &&
        (r.integrationStatus === "FAILED" ||
          (["PENDING", "PROCESSING", "RETRYING"].includes(
            r.integrationStatus,
          ) &&
            now - Date.parse(snapshot.submittedAt) >= 60000)) &&
        submitter &&
        customer(submitter)
      )
        add(
          "order.processing_delayed",
          submitter,
          r.id,
          r.id,
          "order",
          new Date(now).toISOString(),
        );
    } else if (r.status !== "PENDING" && r.decidedAt) {
      const type =
        r.status === "APPROVED"
          ? "order.cancellation_approved"
          : "order.cancellation_rejected";
      if (
        customer(r.requesterId) ||
        sales(r.requesterId) ||
        users.some(
          (u) =>
            u.id === r.requesterId &&
            u.companyId === null &&
            u.role === "INTERNAL_ADMIN" &&
            u.status === "ACTIVE",
        )
      )
        add(type, r.requesterId, r.id, r.orderId, "order", r.decidedAt);
      if (submitter && submitter !== r.requesterId && customer(submitter))
        add(type, submitter, r.id, r.orderId, "order", r.decidedAt);
    }
  }
  return events;
}
export function createBusinessNotifications(
  source: BusinessNotificationSource,
  eventId: (key: string) => string,
  now = Date.now,
) {
  return {
    async page(input: NotificationCursor = { kind: 0, after: null }) {
      const cursor = notificationCursor(input);
      return source.runPage(cursor, async (contexts, sink) => {
        if (
          !Array.isArray(contexts) ||
          contexts.length > 50 ||
          !sink.appendOnce
        )
          throw new NotificationError("storage_failed");
        for (const context of contexts)
          for (const record of businessNotificationRecords(
            context,
            now(),
            eventId,
          ))
            await sink.appendOnce(record);
      });
    },
  };
}
export type BusinessNotifications = ReturnType<
  typeof createBusinessNotifications
>;
