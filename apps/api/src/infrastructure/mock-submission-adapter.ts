import {
  parseErpEnvironment,
  type ErpEnvironment,
} from "@b2b-portal/config/server";

export interface MockSubmissionRequest {
  deliveryRequest?: import("../services/delivery-request.js").DeliveryRequest;
  externalRequestReference: string;
  portalOrderId: string;
  customerId: string;
  items: {
    productId: string;
    quantity: string;
    sellingUom: string;
    unitPrice: string;
    currency: string;
    snapshot: { sku: string; name: string };
  }[];
}
export type MockSubmissionResult =
  | { outcome: "accepted"; erpOrderReference: string }
  | { outcome: "rejected"; code: string }
  | { outcome: "uncertain" };

/** One attempt only. Any unverified response is uncertain: the mock ledger is
 * process-local, so callers must not automatically repeat an uncertain send. */
export function createMockSubmissionAdapter(config: ErpEnvironment) {
  const parsed = parseErpEnvironment({
    ERP_BASE_URL: config.baseUrl,
    ERP_TIMEOUT_MS: String(config.timeoutMs),
  });
  if (!parsed) throw new Error("Submission adapter unavailable.");
  return {
    async supportsDelivery() {
      try {
        const response = await fetch(new URL("capabilities", parsed.baseUrl), {
          redirect: "error",
          signal: AbortSignal.timeout(parsed.timeoutMs),
        });
        return (
          response.ok &&
          ((await response.json()) as { deliveryRequests?: unknown })
            .deliveryRequests === true
        );
      } catch {
        return false;
      }
    },
    async send(request: MockSubmissionRequest): Promise<MockSubmissionResult> {
      const payload = JSON.stringify(request);
      if (Buffer.byteLength(payload) > 32768) return { outcome: "uncertain" };
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), parsed.timeoutMs);
      try {
        const response = await fetch(new URL("submissions", parsed.baseUrl), {
          method: "POST",
          headers: {
            accept: "application/json",
            "content-type": "application/json",
          },
          body: payload,
          redirect: "error",
          signal: controller.signal,
        });
        if (
          ![200, 201, 500, 503, 504].includes(response.status) ||
          !/^application\/json(?:\s*;|$)/i.test(
            response.headers.get("content-type") ?? "",
          ) ||
          !response.body
        ) {
          await response.body?.cancel();
          return { outcome: "uncertain" };
        }
        const reader = response.body.getReader(),
          decoder = new TextDecoder("utf-8", { fatal: true });
        let size = 0,
          text = "";
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > 65536) return { outcome: "uncertain" };
            text += decoder.decode(value, { stream: true });
          }
          text += decoder.decode();
        } finally {
          await reader.cancel().catch(() => {});
          reader.releaseLock();
        }
        const receipt = JSON.parse(text);
        if (
          !receipt ||
          typeof receipt !== "object" ||
          receipt.externalRequestReference !==
            request.externalRequestReference ||
          receipt.portalOrderId !== request.portalOrderId ||
          receipt.customerId !== request.customerId
        )
          return { outcome: "uncertain" };
        // These exact Mock fixtures explicitly guarantee no order was created.
        // A network timeout or any uncorrelated/unrecognized response remains unknown.
        const safeTechnical: Record<number, string> = {
          500: "ERP_TEMPORARY_FAILURE",
          503: "ERP_UNAVAILABLE",
          504: "ERP_TIMEOUT",
        };
        if (
          safeTechnical[response.status] &&
          receipt.error?.code === safeTechnical[response.status]
        )
          return { outcome: "rejected", code: receipt.error.code };
        if (response.status !== 200 && response.status !== 201)
          return { outcome: "uncertain" };
        if (
          receipt.outcome === "rejected" &&
          [
            "ERP_VALIDATION_FAILED",
            "CREDIT_HOLD",
            "INSUFFICIENT_STOCK",
            "INVALID_ITEM",
          ].includes(receipt.rejection?.code)
        )
          return { outcome: "rejected", code: receipt.rejection.code };
        const order = receipt.order;
        if (
          !["accepted", "existing-order"].includes(receipt.outcome) ||
          !order ||
          order.portalOrderId !== request.portalOrderId ||
          order.customerId !== request.customerId ||
          order.status !== "created" ||
          (request.deliveryRequest !== undefined &&
            (!order.deliveryRequest ||
              order.deliveryRequest.date !== request.deliveryRequest.date ||
              order.deliveryRequest.instructions !==
                request.deliveryRequest.instructions)) ||
          typeof order.erpOrderId !== "string" ||
          !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(
            order.erpOrderId,
          ) ||
          !Array.isArray(order.items) ||
          order.items.length !== request.items.length ||
          order.items.some((item: Record<string, unknown>, index: number) => {
            const expected = request.items[index];
            const snapshot = item?.snapshot as
              Record<string, unknown> | undefined;
            return (
              !expected ||
              !item ||
              item.productId !== expected.productId ||
              item.quantity !== expected.quantity ||
              item.sellingUom !== expected.sellingUom ||
              item.unitPrice !== expected.unitPrice ||
              item.currency !== expected.currency ||
              snapshot?.sku !== expected.snapshot.sku ||
              snapshot?.name !== expected.snapshot.name
            );
          })
        )
          return { outcome: "uncertain" };
        return { outcome: "accepted", erpOrderReference: order.erpOrderId };
      } catch {
        return { outcome: "uncertain" };
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
