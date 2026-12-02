import {
  createContext,
  useContext,
  useState,
  useMemo,
  useSyncExternalStore,
  useEffect,
  type ReactNode,
} from "react";
import { SessionClient } from "./session";
import { Button } from "../../shared/ui";
import {
  createPasswordFlows,
  httpPasswordProducer,
  type PasswordFlows,
} from "./passwords";
export type { PasswordFlows } from "./passwords";

/** Feature-level UI port, not an invented HTTP DTO. Bind only after producer handoff. */
const AuthContext = createContext<{
  client: SessionClient;
  passwords: PasswordFlows;
} | null>(null);
export function AuthProvider({
  children,
  client: supplied,
  passwords,
  restoreSession = true,
}: {
  children: ReactNode;
  client?: SessionClient;
  passwords?: PasswordFlows;
  restoreSession?: boolean;
}) {
  const [client] = useState(
    () =>
      supplied ??
      new SessionClient(
        fetch,
        Date.now,
        restoreSession && typeof window !== "undefined",
      ),
  );
  const restoration = useSyncExternalStore(
    client.subscribe,
    client.restorationSnapshot,
    client.restorationSnapshot,
  );
  useEffect(() => {
    void client.restore();
  }, [client]);
  const connected = useMemo(
    () => createPasswordFlows(httpPasswordProducer(client)),
    [client],
  );
  if (restoration !== "ready")
    return (
      <main id="main-content" className="public-main">
        <div className="auth-form">
          <h1>
            {restoration === "unavailable"
              ? "Unable to restore your session"
              : "Restoring your session"}
          </h1>
          <p role="status">
            {restoration === "unavailable"
              ? "Check your connection and try again, or sign in again."
              : "Please wait while we confirm your account access."}
          </p>
          {restoration === "unavailable" && (
            <>
              <Button onClick={() => void client.restore()}>Try again</Button>
              <Button variant="secondary" onClick={() => client.clear()}>
                Sign in again
              </Button>
            </>
          )}
        </div>
      </main>
    );
  return (
    <AuthContext
      value={{
        client,
        passwords: passwords ?? connected,
      }}
    >
      {children}
    </AuthContext>
  );
}
export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("Authentication provider is missing.");
  const user = useSyncExternalStore(
    context.client.subscribe,
    context.client.snapshot,
    context.client.snapshot,
  );
  return { ...context, user };
}
