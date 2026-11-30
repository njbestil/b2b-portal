import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
let vite, api, ui;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true },
  });
  api = await vite.ssrLoadModule("/src/features/company-users/api.ts");
  ui = await vite.ssrLoadModule("/src/features/company-users/UsersPage.tsx");
});
after(() => vite?.close());
const id = "12345678-1234-4234-8234-123456789abc",
  other = "22345678-1234-4234-8234-123456789abc";
const row = {
  id: other,
  companyId: id,
  displayName: "<Customer>",
  email: "user@example.test",
  role: "CUSTOMER_USER",
  status: "ACTIVE",
  mustChangePassword: true,
};
test("directory projection rejects foreign scope, duplicate pages and malformed commands before sending", async () => {
  assert.throws(() => api.companyUser({ ...row, companyId: other }, id));
  assert.equal(
    api.companyUser({ ...row, passwordHash: "PRIVATE" }, id).passwordHash,
    undefined,
  );
  const requests = [],
    user = {
      id,
      companyId: id,
      role: "CUSTOMER_ADMIN",
      mustChangePassword: false,
    },
    signal = new AbortController().signal;
  const c = new api.CompanyUsersClient({}, user, async (op) => {
    requests.push(op);
    return { items: [row, row], offset: 0, limit: 20, total: 2 };
  });
  await assert.rejects(c.list(0, signal));
  for (const bad of [
    { ...row, id: "../admin" },
    { ...row, role: "CUSTOMER_ADMIN" },
    { ...row, status: "DEACTIVATED" },
    { ...row, companyId: other },
  ])
    await assert.rejects(c.deactivate(bad, signal));
  assert.equal(requests.length, 1);
  assert.equal(
    Object.keys(
      api.newUserErrors({
        displayName: "",
        email: "bad",
        temporaryPassword: "",
      }),
    ).length,
    3,
  );
  assert.equal(api.canDeactivate({ ...row, id }, id), false);
});
test("native table and labelled creation fields escape data and expose only supported actions", () => {
  const html = renderToStaticMarkup(
    createElement(ui.UsersTable, {
      items: [
        row,
        { ...row, id, role: "CUSTOMER_ADMIN", mustChangePassword: null },
      ],
      ownId: id,
      busy: false,
      onDeactivate: () => {},
    }),
  );
  assert.match(html, /<table/);
  assert.match(html, /scope="col"/);
  assert.match(html, /&lt;Customer&gt;/);
  assert.match(html, /First sign-in/);
  assert.match(html, /Not recorded/);
  assert.equal((html.match(/<button/g) || []).length, 1);
  assert.doesNotMatch(html, /Reset access|Last login/);
  const form = renderToStaticMarkup(
    createElement(ui.CreateUserForm, {
      busy: false,
      onCreate: async () => {},
      onCancel: () => {},
    }),
  );
  assert.match(form, /type="password"/);
  assert.match(form, /autoComplete="new-password"/);
  assert.match(form, /Temporary password/);
  assert.doesNotMatch(form, /role="combobox"/);
});
