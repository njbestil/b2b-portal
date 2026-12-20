import { useState, useEffect } from "react";
import { useAuth } from "../authentication/AuthContext";
import { object, RemoteError, safeText } from "../../shared/remote";
export type RequestChoice = { date?: string; instructions?: string };
export function readRequest(raw: unknown): RequestChoice | undefined {
  if (raw === undefined) return undefined;
  if (
    !object(raw) ||
    (!raw.date && !raw.instructions) ||
    (raw.date !== undefined &&
      (typeof raw.date !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(raw.date) ||
        !Number.isFinite(Date.parse(raw.date)) ||
        new Date(raw.date).toISOString().slice(0, 10) !== raw.date)) ||
    (raw.instructions !== undefined && !safeText(raw.instructions, 500))
  )
    throw new RemoteError("unavailable");
  return {
    ...(typeof raw.date === "string" ? { date: raw.date } : {}),
    ...(typeof raw.instructions === "string"
      ? { instructions: raw.instructions }
      : {}),
  };
}
export function RequestSummary({
  request,
}: {
  request?: RequestChoice | undefined;
}) {
  return request ? (
    <div className="history-notice">
      {request.date && (
        <p>
          Requested delivery <strong>{request.date}</strong> (Dubai). The
          supplier has not promised this date.
        </p>
      )}
      {request.instructions && (
        <p>Delivery instructions · {request.instructions}</p>
      )}
    </div>
  ) : null;
}
export function DeliveryFields({
  value,
  disabled,
  change,
}: {
  value: RequestChoice | undefined;
  disabled: boolean;
  change: (v: RequestChoice | undefined) => void;
}) {
  const { client } = useAuth(),
    [enabled, setEnabled] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void client
      .request("/api/v1/orders/delivery-capabilities", {
        method: "GET",
        signal: controller.signal,
      })
      .then(async (r) => {
        if (
          r.ok &&
          (await r.json())?.data?.supported === true &&
          !controller.signal.aborted
        )
          setEnabled(true);
      })
      .catch(() => {});
    return () => controller.abort();
  }, [client]);
  const [today] = useState(() =>
    new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10),
  );
  if (!enabled) return null;
  function update(date: string, instructions: string) {
    change(
      date || instructions
        ? {
            ...(date ? { date } : {}),
            ...(instructions ? { instructions } : {}),
          }
        : undefined,
    );
  }
  return (
    <fieldset className="panel" disabled={disabled}>
      <legend>Delivery preferences (optional)</legend>
      <p>
        Dates use Dubai time. A requested date is subject to supplier
        confirmation.
      </p>
      <label className="field">
        Requested date
        <input
          type="date"
          min={today}
          value={value?.date ?? ""}
          onChange={(e) => update(e.target.value, value?.instructions ?? "")}
        />
      </label>
      <label className="field">
        Delivery instructions (up to 500 characters)
        <input
          maxLength={500}
          value={value?.instructions ?? ""}
          onChange={(e) => update(value?.date ?? "", e.target.value)}
        />
      </label>
      {value?.date && value.date < today && (
        <p role="alert">Choose today or a later date in Dubai.</p>
      )}
    </fieldset>
  );
}
