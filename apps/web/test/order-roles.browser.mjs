import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { salesFixture } from "../../api/test/helpers/sales-ui-fixture.mjs";
import { adminOrdersFixture } from "../../api/test/helpers/admin-orders-fixture.mjs";
import { oldPassword } from "../../api/test/helpers/auth-fixture.mjs";

// Opt-in browser verification. See docs/order-verification.md for setup.
if (!process.env.ORDER_QA_TOOLS)
  throw new Error("Set ORDER_QA_TOOLS to the isolated browser tools directory");
const requireTools = createRequire(
  process.env.ORDER_QA_TOOLS + "/package.json",
);
const { chromium } = requireTools("playwright-core");
const { build } = requireTools("esbuild");
test("Orders across roles and viewport sizes", async (t) => {
  const reader = await build({
    entryPoints: [requireTools.resolve("@guidepup/virtual-screen-reader")],
    bundle: true,
    write: false,
    globalName: "guidepup",
    platform: "browser",
  });
  const browser = await chromium.launch({ channel: "chrome" });
  t.after(() => browser.close());
  for (const admin of [true, false]) {
    const f = admin
      ? await adminOrdersFixture(t)
      : await salesFixture(t, "json");
    const vite = await preview({
      root: fileURLToPath(new URL("../", import.meta.url)),
      configFile: false,
      preview: {
        host: "127.0.0.1",
        port: 0,
        proxy: { "/api": { target: f.url, changeOrigin: false } },
      },
    });

    t.after(() => vite.close());
    for (const index of admin ? [0] : [1, 2, 3]) {
      const user = f.data.users[index];
      assert.equal(
        user.role,
        ["INTERNAL_ADMIN", "SALES_STAFF", "CUSTOMER_ADMIN", "CUSTOMER_USER"][
          index
        ],
      );
      for (const width of [1366, 390])
        await t.test(user.role + " " + width, async (sub) => {
          const page = await browser.newPage({
            viewport: { width, height: 844 },
          });
          sub.after(() => page.close());
          page.setDefaultTimeout(10000);
          await page.goto(vite.resolvedUrls.local[0] + "login");
          const dashboard = page.waitForResponse(
            (r) => new URL(r.url()).pathname === "/api/v1/dashboard",
          );
          await page.locator("input[type=email]").fill(user.email);
          await page.locator("input[type=password]").fill(oldPassword);
          await page
            .getByRole("button", { name: "Sign in to portal" })
            .press("Enter");
          await page.waitForURL((url) => url.pathname !== "/login");
          await dashboard;
          if (width === 390)
            await page
              .getByRole("button", { name: "Workspace menu", exact: true })
              .press("Enter");
          await page
            .getByRole("link", { name: "Orders", exact: true })
            .first()
            .press("Enter");
          await page.waitForURL("**/orders");
          const main = page.getByRole("main");
          await main
            .getByRole("heading", { name: "Orders", exact: true })
            .first()
            .waitFor();
          await main.getByRole("table").first().waitFor();
          const buttons = main.locator(
            ".table-footer .table-pagination button:visible",
          );
          await buttons.first().waitFor();
          const bounds = await buttons.evaluateAll((nodes) =>
            nodes.map((n) => n.getBoundingClientRect().toJSON()),
          );
          assert.ok(bounds.length >= 3);
          assert.ok(
            bounds.every(
              (b) => b.y === bounds[0].y && b.height === bounds[0].height,
            ),
            JSON.stringify(bounds),
          );
          const create = main.getByRole(admin ? "button" : "link", {
            name: "Create order",
            exact: true,
          });
          await create.waitFor();
          const refreshButton = main.getByRole("button", {
            name: /^Refresh (history|order list)$/,
          });
          const header = main.locator(".welcome");
          assert.equal(
            await header
              .locator(".page-header-actions > :last-child")
              .getAttribute("aria-label"),
            await refreshButton.getAttribute("aria-label"),
          );
          const headingBox = await header.locator("h1").boundingBox();
          const title = header.locator("h1");
          await title.focus();
          assert.equal(
            await title.evaluate(
              (el) => globalThis.getComputedStyle(el).outlineStyle,
            ),
            "none",
          );
          await title.press("Tab");
          assert.ok(
            await header.locator(".page-header-actions :focus-visible").count(),
          );
          const refreshPosition = await refreshButton.boundingBox(),
            createPosition = await create.boundingBox();
          assert.ok(
            refreshPosition.x > createPosition.x &&
              Math.abs(refreshPosition.y - createPosition.y) < 3,
          );
          if (width >= 1000) {
            assert.ok(
              Math.abs(
                headingBox.y +
                  headingBox.height / 2 -
                  refreshPosition.y -
                  refreshPosition.height / 2,
              ) < 2,
            );
          }
          const fields = main.locator(".order-filters");
          if (width >= 1366) {
            assert.ok(
              await fields.evaluate((el) => el.scrollWidth <= el.clientWidth),
            );
            const tops = await fields
              .locator(
                "input:visible,select:visible,button:visible,summary:visible",
              )
              .evaluateAll((nodes) =>
                nodes.map((n) => n.getBoundingClientRect().top),
              );
            assert.ok(
              Math.max(...tops) - Math.min(...tops) < 2,
              JSON.stringify(tops),
            );
          }
          const colors = await fields
            .locator("input:visible,select:visible")
            .evaluateAll((nodes) =>
              nodes.map(
                (node) => globalThis.getComputedStyle(node).borderTopColor,
              ),
            );
          assert.equal(colors.length, index >= 2 ? 4 : 5);
          const heights = await fields
            .locator("input:visible,select:visible")
            .evaluateAll((nodes) =>
              nodes.map((n) => n.getBoundingClientRect().height),
            );
          assert.ok(
            heights.every((height) => height === 44),
            heights.join(","),
          );
          assert.ok(
            colors.every((color) => color === "rgb(223, 229, 226)"),
            colors.join(","),
          );
          assert.equal(
            await fields
              .locator("label:has(input[type=date]) > span")
              .first()
              .evaluate((el) =>
                Number(globalThis.getComputedStyle(el).fontWeight),
              ),
            700,
          );
          if (index >= 2)
            assert.equal(
              await main.getByRole("combobox", { name: /company/i }).count(),
              0,
            );
          const size = main.getByRole("combobox", { name: "Rows per page" });
          assert.equal(await size.inputValue(), "5");
          assert.equal(
            await create.evaluate(
              (el) => globalThis.getComputedStyle(el).boxShadow,
            ),
            "none",
          );
          if (admin) {
            await main.getByText("25 matching orders").waitFor();
            const rows = main.locator("tbody tr");
            assert.equal(await rows.count(), 5);
            const footer = main.locator(".table-footer");
            await footer.getByText("1\u20135 of 25 orders").waitFor();
            await footer
              .getByRole("button", { name: "Next", exact: true })
              .click();
            await footer.getByText("6\u201310 of 25 orders").waitFor();
            await rows.first().hover();
            await page.waitForFunction(
              () =>
                globalThis.getComputedStyle(
                  globalThis.document.querySelector(
                    ".order-workspace tbody tr",
                  ),
                ).boxShadow !== "none",
            );

            for (const n of [10, 20, 5]) {
              await size.selectOption(String(n));
              await rows.nth(n - 1).waitFor();
              await main.getByText("25 matching orders").waitFor();
              assert.equal(await rows.count(), n);
            }
            const actions = fields.locator(".filter-actions");
            const more = actions.locator("summary");
            assert.equal(await actions.locator("button").count(), 2);
            await more.click();
            assert.equal(await actions.locator("details button").count(), 0);
            await actions.getByLabel("Creator name").fill("Example");
            await actions.getByText("Clear filters", { exact: true }).click();
            await more.click();
            assert.equal(
              await actions.getByLabel("Creator name").inputValue(),
              "",
            );
            await actions.getByLabel("Creator name").press("Escape");
            const search = main.getByRole("searchbox");
            const company = main.getByRole("combobox", {
              name: "Company",
              exact: true,
            });
            if (width >= 1000) {
              const a = await search.boundingBox(),
                b = await company.boundingBox();
              assert.ok(a.x < b.x && Math.abs(a.y - b.y) < 3);
            }
            await main.getByRole("button", { name: /^Open / }).click();
            await main.getByText("23 matching orders").waitFor();
            const apply = fields.getByRole("button", { name: "Apply filters" });
            await company.selectOption(f.data.companies[0].id);
            await apply.click();
            await main.getByText("22 matching orders").waitFor();
            await main.getByRole("button", { name: /^Drafts / }).click();
            await main.getByText("1 matching order", { exact: true }).waitFor();
            await company.selectOption("");
            await main.getByRole("button", { name: /^All orders / }).click();
            await search.fill("SYNTHETIC-23");
            await apply.click();
            await main.getByText("1 matching order", { exact: true }).waitFor();
            await main
              .getByText("SYNTHETIC-23", { exact: true })
              .first()
              .waitFor();
            await refreshButton.click();
            await fields.getByRole("button", { name: "Clear filters" }).click();
            await main.getByText("25 matching orders").waitFor();
            assert.equal(await search.inputValue(), "");
          }
          await create.focus();
          await page.keyboard.press("Tab");
          assert.equal(
            await create.evaluate(
              (el) => el === el.ownerDocument.activeElement,
            ),
            false,
          );
          await page.keyboard.press("Shift+Tab");
          assert.equal(
            await create.evaluate(
              (el) => el === el.ownerDocument.activeElement,
            ),
            true,
          );
          assert.ok(
            await page.evaluate(
              () =>
                globalThis.document.documentElement.scrollWidth <=
                globalThis.innerWidth,
            ),
          );
          await page.addScriptTag({ content: reader.outputFiles[0].text });
          const phrases = await main.evaluate(async (container) => {
            const { virtual } = globalThis.guidepup;
            await virtual.start({ container });
            try {
              for (let i = 0; i < 75; i++) await virtual.next();
              return await virtual.spokenPhraseLog();
            } finally {
              await virtual.stop();
            }
          });
          assert.match(phrases.join(" "), /Create order/i);
          assert.ok(
            phrases.includes(
              index >= 2
                ? "heading, Company orders, level 1"
                : "heading, Orders, level 1",
            ),
          );
        });
    }
  }
});
