import { filterOrderRows } from "../../services/order-history-filters.js";
import type { CompanyRepository } from "../../repositories/companies.js";
import type {
  CatalogProduct,
  CatalogRepository,
} from "../../repositories/catalog.js";
import type {
  CustomerUserProfile,
  UserRepository,
} from "../../repositories/users.js";
import type { OrderRepository } from "../../repositories/orders.js";
import type { OrderSummary } from "../../repositories/orders.js";
import type { CompanyScope, PageRequest } from "../../repositories/common.js";
import { checkedPage, checkedScope } from "../../services/query-input.js";
import {
  checkedCatalogFilters,
  matchesCatalog,
} from "../../services/catalog-filters.js";
import type { JsonPrice, JsonUser } from "./models.js";
import type { JsonFileStore } from "./store.js";

const companyScope = (scope: CompanyScope) =>
  checkedScope(scope).companyId.toLowerCase();

const ascending = (a: { id: string }, b: { id: string }) =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const pageOf = <T>(rows: T[], page: PageRequest) => ({
  items: rows.slice(page.offset, page.offset + page.limit),
  total: rows.length,
});
const customer = (row: JsonUser): row is CustomerUserProfile =>
  row.role === "CUSTOMER_ADMIN" || row.role === "CUSTOMER_USER";
const orderSummary = ({
  id,
  companyId,
  orderNumber,
  createdByUserId,
  createdAt,
  status,
  integrationStatus,
}: OrderSummary): OrderSummary => ({
  id,
  companyId,
  orderNumber,
  createdByUserId,
  createdAt,
  status,
  integrationStatus,
});

export function createJsonRepositories(
  store: JsonFileStore,
  now: () => Date = () => new Date(),
): {
  companies: CompanyRepository;
  users: UserRepository;
  catalog: CatalogRepository;
  orders: OrderRepository;
} {
  const companyUsers = async (companyId: string) =>
    (await store.read("users"))
      .filter(
        (row): row is CustomerUserProfile =>
          customer(row) && row.companyId === companyId,
      )
      .map(({ id, companyId, displayName, role, status }) => ({
        id,
        companyId,
        displayName,
        role,
        status,
      }));
  const companyOrders = async (companyId: string) =>
    (await store.read("orders")).filter(
      (row) =>
        row.companyId === companyId &&
        !(row.status === "DRAFT" && row.ownership),
    );
  const catalog = async (companyId: string): Promise<CatalogProduct[]> => {
    const at = now().getTime();
    if (!Number.isFinite(at))
      throw new TypeError("A valid repository clock is required.");
    const valid = (price: JsonPrice | null | undefined): price is JsonPrice =>
      !!price &&
      (price.validFrom === null || Date.parse(price.validFrom) <= at) &&
      (price.validTo === null || at < Date.parse(price.validTo));
    const [products, access, prices] = await Promise.all([
      store.read("products"),
      store.read("customer_product_access"),
      store.read("customer_product_prices"),
    ]);
    const eligible = new Set(
      access
        .filter((row) => row.companyId === companyId && row.eligible)
        .map((row) => row.productId),
    );
    const customerPrices = new Map(
      prices
        .filter((row) => row.companyId === companyId)
        .map((row) => [row.productId, row.price]),
    );
    return products
      .filter((row) => row.active && eligible.has(row.id))
      .map((row) => {
        const custom = customerPrices.get(row.id);
        const resolved = valid(custom)
          ? custom
          : valid(row.defaultPrice)
            ? row.defaultPrice
            : null;
        return {
          ...(row.metadata === undefined ? {} : { metadata: row.metadata }),
          id: row.id,
          sku: row.sku,
          name: row.name,
          sellingUom: row.sellingUom,
          minimumOrderQuantity: row.minimumOrderQuantity,
          price: resolved
            ? { amount: resolved.amount, currency: resolved.currency }
            : null,
        };
      });
  };
  return {
    companies: {
      async findById(scope) {
        const companyId = companyScope(scope);
        const row = (await store.read("companies")).find(
          (row) => row.id === companyId,
        );
        if (!row) return null;
        const { id, legalName, tradeName, status, erpCustomerReference } = row;
        return { id, legalName, tradeName, status, erpCustomerReference };
      },
    },
    users: {
      async findCustomerById(scope, userId) {
        const companyId = companyScope(scope);
        return (
          (await companyUsers(companyId)).find(
            (row) => row.id === userId.toLowerCase(),
          ) ?? null
        );
      },
      async listCustomers(scope, page) {
        const companyId = companyScope(scope);
        const request = checkedPage(page);
        return pageOf((await companyUsers(companyId)).sort(ascending), request);
      },
    },
    catalog: {
      async findEligibleById(scope, productId) {
        const companyId = companyScope(scope);
        return (
          (await catalog(companyId)).find(
            (row) => row.id === productId.toLowerCase(),
          ) ?? null
        );
      },
      async listEligible(scope, page, filters) {
        const companyId = companyScope(scope);
        const request = checkedPage(page);
        const checked = checkedCatalogFilters(filters);
        return pageOf(
          (await catalog(companyId))
            .filter((row) => matchesCatalog(row, checked))
            .sort(ascending),
          request,
        );
      },
    },
    orders: {
      async findHistory(scope, orderId) {
        const row = (await companyOrders(companyScope(scope))).find(
          (r) => r.id === orderId.toLowerCase() && r.status !== "DRAFT",
        );
        // A direct Admin submission after takeover has a different submitter and creator.
        if (row?.ownership?.length)
          return {
            ...orderSummary(row),
            confirmedByUserId: row.ownership.at(-1)!.owner,
            source: row.creationOrigin?.source ?? null,
            snapshot: row.submittedSnapshot ?? null,
          };
        return row
          ? {
              ...orderSummary(row),
              source: row.creationOrigin?.source ?? null,
              snapshot: row.submittedSnapshot ?? null,
            }
          : null;
      },
      async listHistory(scope, page, filters) {
        const { items, counts } = filterOrderRows(
          (await companyOrders(companyScope(scope))).filter(
            (r) => r.status !== "DRAFT",
          ),
          filters,
        );
        const rows = items.sort(
          (a, b) => b.createdAt.localeCompare(a.createdAt) || ascending(a, b),
        );
        return { ...pageOf(rows.map(orderSummary), checkedPage(page)), counts };
      },
      async findById(scope, orderId) {
        const companyId = companyScope(scope);
        const row =
          (await companyOrders(companyId)).find(
            (row) => row.id === orderId.toLowerCase(),
          ) ?? null;
        return row ? orderSummary(row) : null;
      },
      async list(scope, page, draftOwner) {
        const companyId = companyScope(scope);
        const request = checkedPage(page);
        const rows = (await companyOrders(companyId))
          .filter(
            (r) =>
              !draftOwner ||
              (r.status === "DRAFT" && r.createdByUserId === draftOwner),
          )
          .sort(
            (a, b) => b.createdAt.localeCompare(a.createdAt) || ascending(a, b),
          );
        return pageOf(rows.map(orderSummary), request);
      },
    },
  };
}
