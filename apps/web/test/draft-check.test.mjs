import assert from "node:assert/strict";
import test, { before, after } from "node:test";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
let server, api, ui;
const basket = {
  draft: { id: randomUUID(), version: "v1" },
  items: [{ id: randomUUID() }],
};
before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true, hmr: false },
  });
  api = await server.ssrLoadModule("/src/features/order-drafts/api.ts");
  ui = await server.ssrLoadModule("/src/features/order-drafts/DraftCheck.tsx");
});
after(() => server.close());
test("both customer roles check only the saved version, never submit", async () => {
  for (const role of ["CUSTOMER_ADMIN", "CUSTOMER_USER"]) {
    const calls = [];
    const client = new api.DraftClient(
      {
        request: async (path, options) => {
          calls.push([path, options.method, JSON.parse(options.body)]);
          return Response.json({
            success: true,
            requestId: randomUUID(),
            data: { draftVersion: "v1", issues: [], valid: true },
          });
        },
      },
      { role },
    );
    assert.deepEqual(await client.check(basket), []);
    assert.deepEqual(calls, [
      [
        "/api/v1/order-drafts/" + basket.draft.id + "/validate",
        "POST",
        { version: "v1" },
      ],
    ]);
    const html = renderToStaticMarkup(
      createElement(ui.DraftCheck, { client, basket }),
    );
    assert.match(html, /Check saved draft/);
    assert.match(html, /role="status"/);
    assert.match(html, /role="alert"/);
  }
});
test("only report recognized findings on this version and its lines", () => {
  const data = {
    draftVersion: "v1",
    valid: false,
    issues: [
      { code: "INSUFFICIENT_STOCK", itemId: basket.items[0].id },
      { code: "ADDRESS_UNAVAILABLE" },
    ],
  };
  const messages = api.draftFindings(data, basket);
  assert.match(
    renderToStaticMarkup(createElement(ui.DraftFindings, { messages })),
    /Item 1: Reduce the quantity/,
  );
  assert.match(messages[1], /address/);
  assert.match(
    renderToStaticMarkup(createElement(ui.DraftFindings, { messages: [] })),
    /passed/,
  );
  assert.throws(
    () => api.draftFindings({ ...data, draftVersion: "v0" }, basket),
    (e) => e.code === "conflict",
  );
  for (const change of [
    { valid: true },
    { issues: [] },
    { issues: [{ code: "toString" }] },
    { issues: [{ code: "PRICE_CHANGED", itemId: randomUUID() }] },
  ])
    assert.throws(() => api.draftFindings({ ...data, ...change }, basket));
});
