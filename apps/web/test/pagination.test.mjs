import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "vite";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
let vite, ui;
before(async () => {
  vite = await createServer({
    root: fileURLToPath(new URL("../", import.meta.url)),
    server: { middlewareMode: true },
  });
  ui = await vite.ssrLoadModule("/src/shared/Pagination.tsx");
});
after(() => vite?.close());
const click = (element) =>
  element.type(element.props).props.onClick({ preventDefault() {} });

test("Numbered pagination navigates real offsets, names the current page and guards unavailable controls", () => {
  const calls = [],
    props = {
      offset: 0,
      total: 60,
      onPageChange: (n) => calls.push(n),
      label: "User pages",
    };
  const html = renderToStaticMarkup(createElement(ui.Pagination, props));
  assert.match(html, /aria-label="User pages"/);
  assert.match(html, /aria-label="Page 1" aria-current="page"/);
  assert.match(html, /aria-label="Page 3"/);
  const children = ui.Pagination(props).props.children;
  click(children[0]); // Previous is unavailable.
  click(children[1][0]); // Current page is a no-op.
  click(children[1][2]);
  click(children[2]);
  assert.deepEqual(calls, [40, 20]);
  const busy = ui.Pagination({ ...props, busy: true }).props.children;
  click(busy[1][2]);
  click(busy[2]);
  assert.deepEqual(calls, [40, 20]);
});

test("Pagination handles empty data, partial final pages and the existing maximum offset", () => {
  const calls = [],
    change = (n) => calls.push(n);
  const empty = ui.Pagination({ offset: 0, total: 0, onPageChange: change })
    .props.children;
  assert.equal(empty[1].length, 1);
  click(empty[0]);
  click(empty[2]);
  const last = ui.Pagination({ offset: 40, total: 41, onPageChange: change })
    .props.children;
  click(last[2]);
  click(last[0]);
  const capped = ui.Pagination({
    offset: 100000,
    total: 200000,
    onPageChange: change,
  }).props.children;
  click(capped[2]);
  assert.deepEqual(calls, [20]);
  assert.equal(capped[1].at(-1).props.children, 5001);
  assert.deepEqual(ui.paginationPages(1, 3), [1, 2, 3]);
  assert.deepEqual(ui.paginationPages(50, 100), [
    1,
    null,
    49,
    50,
    51,
    null,
    100,
  ]);
});

test("Numbered pages and arrows use the selected page size", () => {
  for (const pageSize of [6, 12]) {
    const calls = [];
    const controls = ui.Pagination({
      offset: pageSize,
      total: pageSize * 2 + 1,
      pageSize,
      onPageChange: (n) => calls.push(n),
    }).props.children;
    click(controls[0]);
    click(controls[1][2]);
    click(controls[2]);
    assert.deepEqual(calls, [0, pageSize * 2, pageSize * 2]);
  }
});

test("Shared table footer shows page sizes and ranges for partial and empty pages", async () => {
  const { TablePagination } = await vite.ssrLoadModule(
    "/src/shared/TablePagination.tsx",
  );
  const render = (offset, total) =>
    renderToStaticMarkup(
      createElement(TablePagination, {
        offset,
        total,
        pageSize: 5,
        noun: "invoice",
        onPageSize: () => {},
        onPageChange: () => {},
      }),
    );
  const html = render(10, 13);
  assert.match(html, /11\u201313 of 13 invoices/);
  assert.deepEqual(
    [...html.matchAll(/<option value="(\d+)"/g)].map((m) => m[1]),
    ["5", "10", "20"],
  );
  assert.match(render(0, 0), /0 invoices/);
});
