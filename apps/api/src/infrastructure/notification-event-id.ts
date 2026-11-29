import { createHash } from "node:crypto";
/** Stable private event identity; injected into the infrastructure-free service. */
export function notificationEventId(key: string) {
  const h = createHash("sha256")
    .update("b2b.business-notification.v1\0")
    .update(key)
    .digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
