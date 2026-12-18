import { useRef, useState } from "react";
import { Button } from "../../shared/ui";
import { RemoteError, remoteMessage } from "../../shared/remote";
import type { Basket, DraftClient } from "./api";
import "./draft-check.css";

export function DraftFindings({ messages }: { messages: string[] }) {
  return messages.length ? (
    <>
      <strong>Review your saved draft</strong>
      <ul>
        {messages.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </>
  ) : (
    <strong>Saved draft passed the current checks.</strong>
  );
}

export function DraftCheck({
  basket,
  client,
}: {
  basket: Basket;
  client: Pick<DraftClient, "check">;
}) {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<string[] | null>(null);
  const [error, setError] = useState("");
  async function check() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMessages(null);
    setError("");
    try {
      setMessages(await client.check(basket));
    } catch (e) {
      setError(
        remoteMessage(
          e instanceof RemoteError ? e : new RemoteError("unavailable"),
        ),
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="draft-check" aria-label="Saved draft check">
      <Button
        variant="secondary"
        unavailable={busy}
        onClick={() => void check()}
      >
        {busy ? "Checking…" : "Check saved draft"}
      </Button>
      <p>
        Save any quantity changes first. This checks current prices, stock and
        delivery. It does not reserve stock or submit the order.
      </p>
      <div role="status" aria-atomic="true">
        {busy
          ? "Checking saved items…"
          : messages && <DraftFindings messages={messages} />}
      </div>
      <div role="alert">{error}</div>
    </section>
  );
}
