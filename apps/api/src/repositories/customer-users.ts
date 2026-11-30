export interface CustomerUserActor {
  readonly userId: string;
  readonly sessionId: string;
  readonly companyId: string;
  readonly accessExpiresAt: string;
}
export interface NewCustomerUser {
  readonly id: string;
  readonly displayName: string;
  readonly email: string;
  readonly passwordHash: string;
}
export interface ManagedCustomerUser {
  readonly id: string;
  readonly companyId: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly role: "CUSTOMER_USER";
  readonly status: "ACTIVE" | "SUSPENDED" | "DEACTIVATED";
  readonly mustChangePassword: boolean;
}
export interface CustomerUserRepository {
  list(
    actor: CustomerUserActor,
    page: CustomerUserPage,
  ): Promise<{ items: CompanyDirectoryUser[]; total: number }>;
  create(
    actor: CustomerUserActor,
    input: NewCustomerUser,
  ): Promise<ManagedCustomerUser>;
  deactivate(
    actor: CustomerUserActor,
    id: string,
    expectedStatus: "ACTIVE" | "SUSPENDED",
  ): Promise<ManagedCustomerUser>;
}
export interface CustomerUserPage {
  readonly offset: number;
  readonly limit: number;
}
export interface CompanyDirectoryUser {
  readonly id: string;
  readonly companyId: string;
  readonly displayName: string;
  readonly email: string | null;
  readonly role: "CUSTOMER_ADMIN" | "CUSTOMER_USER";
  readonly status:
    "PENDING" | "ACTIVE" | "SUSPENDED" | "REJECTED" | "DEACTIVATED";
  readonly mustChangePassword: boolean | null;
}
