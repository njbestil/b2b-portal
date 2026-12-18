import test from "node:test";
import assert from "node:assert/strict";
import {
  parseOrderOrigin as parse,
  OrderOriginError,
} from "../dist/services/order-origin.js";
test("customers cannot forge channel, staff context or attribution", () => {
  for (const role of ["CUSTOMER_USER", "CUSTOMER_ADMIN"]) {
    assert.deepEqual(parse(role, { poReference: "  PO 42 " }), {
      source: "PORTAL",
      poReference: "PO 42",
      internalRemarks: null,
    });
    for (const bad of [
      { source: "PHONE" },
      { internalRemarks: "secret" },
      { role: "INTERNAL_ADMIN" },
      null,
      [],
    ])
      assert.throws(() => parse(role, bad), OrderOriginError);
  }
});
test("staff must identify external orders and explain Other", () => {
  for (const role of ["SALES_STAFF", "INTERNAL_ADMIN"]) {
    for (const source of [
      "PHONE",
      "WHATSAPP",
      "EMAIL",
      "WALK_IN",
      "PURCHASE_ORDER",
      "INTERNAL",
      "OTHER",
    ])
      assert.deepEqual(parse(role, { source, internalRemarks: "  UAE  " }), {
        source,
        internalRemarks: "UAE",
        poReference: null,
      });
    for (const bad of [
      {},
      { source: "PORTAL" },
      { source: "BAD" },
      { source: "OTHER", internalRemarks: " " },
      { source: "EMAIL", userId: "x" },
    ])
      assert.throws(() => parse(role, bad), OrderOriginError);
  }
});
test("bounds and rejects non-text, controls and unsupported actors", () => {
  const input = {
    source: "PHONE",
    poReference: "a".repeat(100),
    internalRemarks: "b".repeat(1000),
  };
  assert.deepEqual(parse("INTERNAL_ADMIN", input), input);
  for (const bad of [
    { poReference: "a".repeat(101) },
    { internalRemarks: "b".repeat(1001) },
    { poReference: "x\n" },
    { internalRemarks: 2 },
    { internalRemarks: "a\u0000b" },
  ])
    assert.throws(
      () => parse("INTERNAL_ADMIN", { ...input, ...bad }),
      OrderOriginError,
    );
  assert.throws(() => parse("UNKNOWN", input), OrderOriginError);
});
