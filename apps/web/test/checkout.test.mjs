import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

test("checkout projects a matching saved version, blocks foreign lines and keeps the same retry key", async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false },
  });
  t.after(() => vite.close());
  const { DraftClient } = await vite.ssrLoadModule(
    "/src/features/order-drafts/api.ts",
  );
  const { checkoutReview, ReviewDetails } = await vite.ssrLoadModule(
    "/src/features/order-drafts/Checkout.tsx",
  );
  const basket = {
    draft: { id: randomUUID(), version: "draft-" + "1".repeat(64) },
    items: [{ id: randomUUID(), quantity: "2" }],
  };
  const quote = {
    priceChanged: true,
    token: "direct-" + "a".repeat(64),
    version: basket.draft.version,
    currency: "AED",
    total: "30.00",
    delivery: {
      label: "Home",
      line1: "Test address",
      contactName: null,
      contactPhone: null,
    },
    items: [
      {
        itemId: basket.items[0].id,
        name: "Rice",
        sellingUom: "Bag",
        unitPrice: "15",
        quantity: "2",
        lineTotal: "30.00",
        currency: "AED",
      },
    ],
  };
  const calls = [];
  const client = new DraftClient(
    {
      request: async (path, options) => {
        calls.push({ path, ...options });
        return Response.json({
          success: true,
          requestId: randomUUID(),
          data: path.endsWith("/checkout")
            ? quote
            : { orderId: basket.draft.id },
        });
      },
    },
    {},
  );
  const review = checkoutReview(await client.review(basket), basket);
  const html = renderToStaticMarkup(
    createElement(ReviewDetails, { quote: review }),
  );
  for (const label of [
    "Test address",
    "Rice",
    "AED 30.00",
    "Prices have changed",
  ])
    assert.ok(html.includes(label));
  for (const bad of [
    { version: "old" },
    { token: "wrong" },
    { items: [] },
    { items: [{ ...quote.items[0], itemId: randomUUID() }] },
  ])
    assert.throws(() => checkoutReview({ ...quote, ...bad }, basket));
  await client.place(basket, review.token);
  await client.place(basket, review.token);
  assert.equal(
    calls[0].path,
    "/api/v1/order-drafts/" + basket.draft.id + "/checkout",
  );
  assert.equal(
    calls[1].path,
    "/api/v1/order-drafts/" + basket.draft.id + "/submit",
  );
  assert.equal(calls[1].idempotencyKey, "checkout:" + review.token);
  assert.deepEqual(calls[2], calls[1]);
  assert.deepEqual(JSON.parse(calls[1].body), {
    version: basket.draft.version,
    quoteToken: review.token,
  });
});
