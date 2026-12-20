import { creationOrigin } from "../creation-origin.js";
import { randomUUID } from "node:crypto";
import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";
import type {
  DraftActor,
  OrderDraftRepository,
} from "../../repositories/order-drafts.js";
import type { JsonOrder } from "./models.js";
import type { JsonSecurityCoordinator } from "./security.js";
import { DraftError, draftId } from "../../services/order-drafts.js";
import { SessionError } from "../../services/session-state.js";
import { checkedCommercialTerms } from "../../services/draft-commercial.js";
import {
  checkedDraftItems,
  draftQuantity,
  requireMinimum,
} from "../../services/draft-quantities.js";
import { checkedNote } from "../../services/internal-notes.js";
import {
  checkedAddress,
  addressCollection,
} from "../delivery-address-state.js";
import {
  draftActor,
  canonicalDraft,
  nextDraftTime,
} from "../order-draft-state.js";
import { readJsonSecurityAccount } from "./security-account.js";
import { createJsonSessionFile } from "./session-file.js";
import { createJsonSalesAssignmentFile } from "./sales-assignment-file.js";
import {
  evaluateReorder,
  materializeReorder,
} from "../../services/reorder-evaluation.js";
export function createJsonOrderDrafts(
  security: JsonSecurityCoordinator,
  now = Date.now,
  options: {
    newId?: () => string;
    writeOrders?: (rows: readonly JsonOrder[]) => Promise<void>;
  } = {},
): OrderDraftRepository {
  const sessions = createJsonSessionFile(security.directory),
    newId = options.newId ?? randomUUID,
    write =
      options.writeOrders ??
      ((rows: readonly JsonOrder[]) => security.store.replace("orders", rows));
  async function publish(rows: readonly JsonOrder[], check: () => void) {
    if (
      Buffer.byteLength(JSON.stringify(rows, null, 2) + "\n") >
      10 * 1024 * 1024
    )
      throw new DraftError("unavailable");
    check();
    await write(rows);
  }
  async function file(name: string): Promise<unknown | null> {
    const path = join(security.directory, name);
    try {
      const stat = await lstat(path);
      if (
        !stat.isFile() ||
        stat.isSymbolicLink() ||
        stat.size > 10 * 1024 * 1024
      )
        throw new DraftError("unavailable");
    } catch (e) {
      if (e instanceof Error && "code" in e && e.code === "ENOENT") return null;
      throw e;
    }
    return JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(await readFile(path)),
    );
  }
  async function run<T>(
    actor: DraftActor,
    work: (rows: JsonOrder[], check: () => void) => Promise<T>,
  ): Promise<T> {
    return security.run(async () => {
      try {
        if ((await file("application_intent.json")) !== null)
          throw new DraftError("unavailable");
        const account = await readJsonSecurityAccount(security, actor.userId),
          session =
            (await sessions.read()).find((r) => r.id === actor.sessionId) ??
            null;
        const check = () => draftActor(actor, account, session, now());
        if (
          actor.role === "INTERNAL_ADMIN" &&
          !(await security.store.read("companies")).some(
            (c) => c.id === actor.companyId && c.status === "ACTIVE",
          )
        )
          throw new DraftError("forbidden");
        if (actor.role === "SALES_STAFF") {
          const { rows, companies } =
            await createJsonSalesAssignmentFile(security).read();
          const active = rows.filter(
            (r) =>
              r.companyId === actor.companyId &&
              r.active &&
              r.isPrimary &&
              r.endedAt === null,
          );
          if (
            companies.find((c) => c.id === actor.companyId)?.status !==
              "ACTIVE" ||
            active.length !== 1 ||
            active[0]!.salesStaffUserId !== actor.userId ||
            Date.parse(active[0]!.createdAt) > now()
          )
            throw new DraftError("forbidden");
        }
        check();
        // This writer must not discard unsupported future private order fields.
        const raw = await file("orders.json");
        if (
          !Array.isArray(raw) ||
          raw.some(
            (r) =>
              !r ||
              typeof r !== "object" ||
              Array.isArray(r) ||
              Object.keys(r).some(
                (k) =>
                  ![
                    "id",
                    "companyId",
                    "orderNumber",
                    "createdByUserId",
                    "createdAt",
                    "status",
                    "integrationStatus",
                    "deliveryAddressId",
                    "updatedAt",
                    "items",
                    "commercialBaseline",
                    "creationOrigin",
                    "ownership",
                    "confirmation",
                    "erpOrderReference",
                    "submittedSnapshot",
                  ].includes(k),
              ),
          )
        )
          throw new DraftError("unavailable");
        const rows = await security.store.read("orders");
        check();
        return await work(rows, check);
      } catch (e) {
        if (e instanceof DraftError || e instanceof SessionError) throw e;
        throw new DraftError("unavailable");
      }
    });
  }
  const view = (row: JsonOrder) =>
    canonicalDraft({
      ...row,
      createdByUserId: row.ownership?.at(-1)?.owner ?? row.createdByUserId,
      deliveryAddressId: row.deliveryAddressId ?? null,
      updatedAt: row.updatedAt ?? row.createdAt,
    });
  const owned = (rows: JsonOrder[], actor: DraftActor, id: string) =>
    rows.find(
      (r) =>
        r.id === id &&
        r.companyId === actor.companyId &&
        (r.ownership?.at(-1)?.owner ?? r.createdByUserId) === actor.userId,
    ) ?? null;
  const editable = (row: JsonOrder) =>
    row.status === "DRAFT" &&
    row.integrationStatus === "NOT_SENT" &&
    row.erpOrderReference === undefined;
  async function address(actor: DraftActor, id: string | null) {
    if (id === null) return;
    const raw = await file("delivery_addresses.json");
    if (raw === null) throw new DraftError("not_found");
    if (!Array.isArray(raw)) throw new DraftError("unavailable");
    let rows;
    try {
      rows = raw.map((r) => ({
        ...checkedAddress(r),
        companyId: draftId(r.companyId),
      }));
    } catch {
      throw new DraftError("unavailable");
    }
    const companies = await security.store.read("companies");
    if (
      new Set(rows.map((r) => r.id)).size !== rows.length ||
      rows.some((r) => !companies.some((c) => c.id === r.companyId))
    )
      throw new DraftError("unavailable");
    for (const companyId of new Set(rows.map((r) => r.companyId)))
      addressCollection(
        companyId,
        rows.filter((r) => r.companyId === companyId),
      );
    if (
      !rows.some(
        (r) => r.id === id && r.companyId === actor.companyId && r.active,
      )
    )
      throw new DraftError("not_found");
  }
  return {
    withAttachment: (actor, id, write, work) =>
      run(actor, async (rows, check) => {
        const row = rows.find(
          (r) => r.id === id && r.companyId === actor.companyId,
        );
        if (
          !row ||
          ((write || row.status === "DRAFT") && owned(rows, actor, id) !== row)
        )
          throw new DraftError("not_found");
        if (
          write &&
          (!editable(row) || row.submittedSnapshot || row.confirmation)
        )
          throw new DraftError("conflict");
        check();
        return work();
      }),
    takeover: (actor, id, change) =>
      run(actor, async (rows, check) => {
        if (actor.role !== "INTERNAL_ADMIN") throw new DraftError("forbidden");
        const row = rows.find(
          (r) => r.id === id && r.companyId === actor.companyId,
        );
        if (!row) throw new DraftError("not_found");
        if (!editable(row) || row.submittedSnapshot || row.confirmation)
          throw new DraftError("conflict");
        const draft = view(row),
          owner = draft.createdByUserId;
        if (!change) return { owner, version: draft.version };
        if (owner === actor.userId || draft.version !== change.version)
          throw new DraftError("conflict");
        const at = nextDraftTime(draft.updatedAt, now()),
          updated = {
            ...row,
            updatedAt: at,
            ownership: [
              ...(row.ownership ?? []),
              { previous: owner, owner: actor.userId, at, ...change },
            ],
          };
        await publish(
          rows.map((r) => (r === row ? updated : r)),
          check,
        );
        return {
          owner: actor.userId,
          previous: owner,
          version: view(updated).version,
        };
      }),
    reorder: (actor, id, catalog, origin) =>
      run(actor, async (rows, check) => {
        const source = rows.find(
          (row) => row.id === id && row.companyId === actor.companyId,
        );
        if (
          !source ||
          ![
            "SUBMITTED",
            "CONFIRMED",
            "FULFILLING",
            "DELIVERED",
            "CANCELLED",
          ].includes(source.status)
        )
          throw new DraftError("not_found");
        if (!source.submittedSnapshot) throw new DraftError("conflict");
        const companies = await security.store.read("companies"),
          products = await security.store.read("products"),
          access = await security.store.read("customer_product_access");
        const reference = companies.find(
          (c) => c.id === actor.companyId,
        )?.erpCustomerReference;
        if (!reference) throw new DraftError("unavailable");
        const refs = products.map((p) => ({
          id: p.id,
          reference: p.erpProductReference ?? null,
          eligible:
            p.active &&
            access.some(
              (a) =>
                a.productId === p.id &&
                a.companyId === actor.companyId &&
                a.eligible,
            ),
        }));
        const result = materializeReorder(
          evaluateReorder(
            source.submittedSnapshot,
            actor.companyId,
            id,
            source.ownership?.at(-1)?.owner ?? source.createdByUserId,
            reference,
            refs,
            catalog,
            now(),
          ),
          newId,
        );
        const draftIdValue = draftId(newId());
        if (
          rows.some(
            (row) =>
              row.id === draftIdValue ||
              row.items?.some((item) =>
                result.items.some((newItem) => newItem.id === item.id),
              ),
          )
        )
          throw new DraftError("conflict");
        let delivery: string | null = source.submittedSnapshot.delivery.id;
        try {
          await address(actor, delivery);
        } catch (e) {
          if (!(e instanceof DraftError) || e.code !== "not_found") throw e;
          delivery = null;
        }
        const time = new Date(now()).toISOString();
        const row: JsonOrder = {
          id: draftIdValue,
          creationOrigin: creationOrigin(
            actor,
            draftIdValue,
            time,
            delivery,
            origin,
          ),
          companyId: actor.companyId,
          createdByUserId: actor.userId,
          orderNumber: null,
          createdAt: time,
          updatedAt: time,
          deliveryAddressId: delivery,
          status: "DRAFT",
          integrationStatus: "NOT_SENT",
          items: result.items,
        };
        const draft = view(row);
        await publish([...rows, row], check);
        return { draft, ...result };
      }),
    acknowledgeTerms: (actor, id, version, terms) =>
      run(actor, async (rows, check) => {
        const row = owned(rows, actor, id);
        if (!row) throw new DraftError("not_found");
        if (!editable(row) || view(row).version !== version)
          throw new DraftError("conflict");
        const checked = checkedCommercialTerms(terms),
          lines = checkedDraftItems(row.items ?? []);
        if (
          checked.length !== lines.length ||
          checked.some(
            (term, i) =>
              term.itemId !== lines[i]?.id ||
              term.productId !== lines[i]?.productId ||
              term.quantity !== lines[i]?.quantity,
          )
        )
          throw new DraftError("conflict");
        const next: JsonOrder = {
          ...row,
          commercialBaseline: checked,
          deliveryAddressId: row.deliveryAddressId ?? null,
          updatedAt: nextDraftTime(row.updatedAt ?? row.createdAt, now()),
        };
        const result = view(next);
        await publish(
          rows.map((r) => (r.id === id ? next : r)),
          check,
        );
        return result;
      }),
    validationContext: (actor, id, version) =>
      run(actor, async (rows, check) => {
        const row = owned(rows, actor, id);
        if (!row) throw new DraftError("not_found");
        if (!editable(row)) throw new DraftError("conflict");
        const draft = view(row);
        if (draft.version !== version) throw new DraftError("conflict");
        const companies = await security.store.read("companies"),
          products = await security.store.read("products");
        const customerReference =
          companies.find((c) => c.id === actor.companyId)
            ?.erpCustomerReference ?? null;
        let addressEligible = false;
        if (draft.deliveryAddressId !== null) {
          try {
            await address(actor, draft.deliveryAddressId);
            addressEligible = true;
          } catch (e) {
            if (!(e instanceof DraftError && e.code === "not_found")) throw e;
          }
        }
        const lines = checkedDraftItems(row.items ?? []).map((line) => ({
          ...line,
          productReference:
            products.find((p) => p.id === line.productId)
              ?.erpProductReference ?? null,
        }));
        check();
        return {
          draft,
          customerReference,
          addressEligible,
          commercialBaseline: row.commercialBaseline ?? null,
          lines,
        };
      }),
    items: (actor, id) =>
      run(actor, async (rows, check) => {
        const row = owned(rows, actor, id);
        if (!row || !editable(row)) throw new DraftError("not_found");
        const result = {
          draft: view(row),
          items: checkedDraftItems(row.items ?? []),
        };
        check();
        return result;
      }),
    changeItem: (actor, id, version, change) =>
      run(actor, async (rows, check) => {
        const row = owned(rows, actor, id);
        if (!row) throw new DraftError("not_found");
        if (!editable(row) || view(row).version !== version)
          throw new DraftError("conflict");
        let items = checkedDraftItems(row.items ?? []);
        const item =
          change.kind === "add"
            ? null
            : items.find((r) => r.id === change.itemId);
        if (change.kind !== "add" && !item) throw new DraftError("not_found");
        if (
          change.kind === "add" &&
          (items.length >= 100 ||
            items.some((r) => r.productId === change.productId))
        )
          throw new DraftError("conflict");
        if (change.kind !== "remove") {
          const productId =
            change.kind === "add" ? change.productId : item!.productId;
          const products = await security.store.read("products"),
            access = await security.store.read("customer_product_access");
          const product = products.find((r) => r.id === productId && r.active);
          if (
            !product ||
            !access.some(
              (r) =>
                r.productId === productId &&
                r.companyId === actor.companyId &&
                r.eligible,
            )
          )
            throw new DraftError("not_found");
          const quantity = draftQuantity(change.quantity);
          requireMinimum(quantity, product.minimumOrderQuantity);
          if (change.kind === "add") {
            let itemId;
            try {
              itemId = draftId(newId());
            } catch {
              throw new DraftError("unavailable");
            }
            if (rows.some((r) => r.items?.some((i) => i.id === itemId)))
              throw new DraftError("conflict");
            items.push({ id: itemId, productId, quantity });
          } else
            items = items.map((r) =>
              r.id === change.itemId ? { ...r, quantity } : r,
            );
        } else items = items.filter((r) => r.id !== change.itemId);
        const next: JsonOrder = {
          ...row,
          items: checkedDraftItems(items),
          deliveryAddressId: row.deliveryAddressId ?? null,
          updatedAt: nextDraftTime(row.updatedAt ?? row.createdAt, now()),
        };
        const result = { draft: view(next), items: next.items! };
        await publish(
          rows.map((r) => (r.id === id ? next : r)),
          check,
        );
        return result;
      }),
    create: (actor, addressId, origin) =>
      run(actor, async (rows, check) => {
        await address(actor, addressId);
        let id: string;
        try {
          id = draftId(newId());
        } catch {
          throw new DraftError("unavailable");
        }
        if (rows.some((r) => r.id === id)) throw new DraftError("conflict");
        const time = new Date(now()).toISOString();
        const row: JsonOrder = {
          id,
          companyId: actor.companyId,
          createdByUserId: actor.userId,
          orderNumber: null,
          createdAt: time,
          updatedAt: time,
          deliveryAddressId: addressId,
          creationOrigin: creationOrigin(actor, id, time, addressId, origin),
          status: "DRAFT",
          integrationStatus: "NOT_SENT",
        };
        const result = view(row);
        await publish([...rows, row], check);
        return result;
      }),
    find: (actor, id) =>
      run(actor, async (rows) => {
        const row = owned(rows, actor, id);
        return row && editable(row) ? view(row) : null;
      }),
    update: (actor, id, version, addressId) =>
      run(actor, async (rows, check) => {
        const row = owned(rows, actor, id);
        if (!row) throw new DraftError("not_found");
        if (!editable(row) || view(row).version !== version)
          throw new DraftError("conflict");
        await address(actor, addressId);
        const next = {
            ...row,
            deliveryAddressId: addressId,
            updatedAt: nextDraftTime(row.updatedAt ?? row.createdAt, now()),
          },
          result = view(next);
        await publish(
          rows.map((r) => (r.id === id ? next : r)),
          check,
        );
        return result;
      }),
    remove: (actor, id, version) =>
      run(actor, async (rows, check) => {
        const row = owned(rows, actor, id);
        if (!row) throw new DraftError("not_found");
        if (row.ownership) throw new DraftError("conflict");
        if (!editable(row) || view(row).version !== version)
          throw new DraftError("conflict");
        if (row.items?.length) throw new DraftError("conflict");
        const raw = await file("order_internal_notes.json");
        if (raw !== null) {
          if (!Array.isArray(raw)) throw new DraftError("unavailable");
          const notes = raw.map(checkedNote);
          if (new Set(notes.map((n) => n.id)).size !== notes.length)
            throw new DraftError("unavailable");
          if (notes.some((n) => n.orderId === id))
            throw new DraftError("conflict");
        }
        await publish(
          rows.filter((r) => r.id !== id),
          check,
        );
      }),
  };
}
