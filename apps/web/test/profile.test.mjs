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
  api = await vite.ssrLoadModule("/src/features/profile/api.ts");
  ui = await vite.ssrLoadModule("/src/features/profile/ProfilePage.tsx");
});
after(() => vite?.close());
const id = "12345678-1234-4234-8234-123456789abc",
  user = {
    id,
    companyId: id,
    role: "CUSTOMER_USER",
    displayName: "Customer",
    mustChangePassword: false,
  },
  row = {
    ...user,
    email: "self@example.test",
    mobile: null,
    status: "ACTIVE",
    version: "a".repeat(64),
  },
  s = new AbortController().signal;
test("self DTO strips private fields, denies foreign identity and preserves existing password policy", () => {
  assert.equal(
    api.profile({ ...row, passwordHash: "PRIVATE" }, user).passwordHash,
    undefined,
  );
  for (const patch of [
    { id: "22345678-1234-4234-8234-123456789abc" },
    { companyId: null },
    { role: "INTERNAL_ADMIN" },
    { status: "SUSPENDED" },
    { version: "bad" },
    { mustChangePassword: true },
  ])
    assert.throws(() => api.profile({ ...row, ...patch }, user));
  assert.ok(api.passwordErrors("old", "weak", "weak").newPassword);
  assert.equal(
    api.passwordErrors("old", " NewSynthetic123! ", " NewSynthetic123! ")
      .newPassword,
    "",
  );
});
test("uncertain rotation clears only its own session, and late completion cannot clear a newer login", async () => {
  let current = user,
    notice;
  const session = {
    snapshot: () => current,
    clear: (n) => {
      notice = n;
      current = null;
    },
  };
  const c = new api.ProfileClient(session, user, async () => {
    throw Error("Synthetic transport failure");
  });
  // A supplied transport is an internal test port: actual HTTP adapter normalizes errors.
  const { RemoteError } = await vite.ssrLoadModule("/src/shared/remote.ts");
  const uncertain = new api.ProfileClient(session, user, async () => {
    throw new RemoteError("unavailable");
  });
  await assert.rejects(
    uncertain.password("old", "NewSynthetic123!", "NewSynthetic123!", s),
  );
  assert.equal(notice, "password-uncertain");
  current = user;
  let resolve;
  const pending = new Promise((r) => {
    resolve = r;
  });
  const late = new api.ProfileClient(session, user, () => pending);
  const writing = late.password(
    "old",
    "NewSynthetic123!",
    "NewSynthetic123!",
    s,
  );
  current = { ...user, displayName: "New login" };
  resolve({ requiresLogin: true });
  await writing;
  assert.equal(current.displayName, "New login");
  await assert.rejects(
    c.password("old", "NewSynthetic123!", "NewSynthetic123!", s),
  );
  assert.ok(current);
});
test("profile forms use native labels, read-only email and password autocomplete without exposing credentials", () => {
  const contact = renderToStaticMarkup(
    createElement(ui.ContactForm, {
      profile: { ...row, displayName: "<Person>" },
      busy: false,
      onSave: async () => {},
    }),
  );
  assert.match(contact, /&lt;Person&gt;/);
  assert.match(contact, /readOnly/);
  assert.match(contact, /type="tel"/);
  const security = renderToStaticMarkup(
    createElement(ui.SecurityForm, { busy: false, onSave: async () => {} }),
  );
  assert.match(security, /current-password/);
  assert.match(security, /new-password/);
  assert.equal((security.match(/type="password"/g) || []).length, 3);
  assert.match(security, /requires a new sign-in/);
});
