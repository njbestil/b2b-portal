import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { randomUUID } from "node:crypto";
test("One active cart per account, with company and role checks and role-specific resume paths", async (t) => {
  const vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null, ws: false },
  });
  t.after(() => vite.close());
  const { activeCart, saveCart, clearCart, cartPath, BuilderSteps } =
    await vite.ssrLoadModule("/src/features/order-drafts/Builder.tsx");
  const map = new Map();
  globalThis.localStorage = {
    getItem: (k) => map.get(k),
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  };
  globalThis.window = new EventTarget();
  t.after(() => {
    delete globalThis.localStorage;
    delete globalThis.window;
  });
  for (const role of [
    "CUSTOMER_ADMIN",
    "CUSTOMER_USER",
    "SALES_STAFF",
    "INTERNAL_ADMIN",
  ]) {
    const company = randomUUID(),
      user = {
        role,
        id: randomUUID(),
        companyId: role.startsWith("CUSTOMER") ? company : null,
      };
    const basket = {
      draft: { id: randomUUID(), createdByUserId: user.id, companyId: company },
      items: [],
    };
    saveCart(user, basket);
    const first = activeCart(user);
    assert.equal(first.id, basket.draft.id);
    assert.ok(
      cartPath(role, first).includes(
        role === "INTERNAL_ADMIN"
          ? "compose=" + company
          : role === "SALES_STAFF"
            ? company + "/assisted-order"
            : "orders?draft=",
      ),
    );
    assert.equal(activeCart({ ...user, id: randomUUID() }), null);
    assert.equal(activeCart({ ...user, companyId: randomUUID() }), null);
    basket.draft.id = randomUUID();
    saveCart(user, basket);
    clearCart(user, first.id);
    assert.equal(activeCart(user).id, basket.draft.id);
    clearCart(user, basket.draft.id);
    assert.equal(activeCart(user), null);
  }
  const html = renderToStaticMarkup(
    createElement(BuilderSteps, { step: 0, busy: false }),
  );
  assert.match(html, /Customer.*Products.*Delivery.*Review/);
  assert.equal(html.match(/disabled/g).length, 4);
});
