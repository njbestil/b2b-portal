import { useState, useEffect } from "react";
import { useAuth } from "../authentication/AuthContext";
import { Button } from "../../shared/ui";
import { entityId } from "../../shared/remote";
export function PurchaseOrder({
  company,
  id,
  editable = false,
}: {
  company?: string;
  id: string;
  editable?: boolean;
}) {
  const { user, client } = useAuth(),
    cid = company ?? user?.companyId;
  const [present, setPresent] = useState<boolean>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [file, setFile] = useState<File>(),
    [refresh, setRefresh] = useState(0);
  const path = "/api/v1/companies/" + cid + "/orders/" + id + "/po-attachment";
  useEffect(() => {
    if (!entityId(cid) || !entityId(id)) return;
    const controller = new AbortController();
    void client
      .request(path + "?status=1", { method: "GET", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw Error();
        const { data } = await response.json();
        if (
          data.enabled &&
          typeof data.present === "boolean" &&
          !controller.signal.aborted
        )
          setPresent(data.present);
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setError("Could not check the purchase order attachment.");
      });
    return () => controller.abort();
  }, [cid, id, path, client, refresh]);
  async function act(method: "GET" | "PUT" | "DELETE") {
    if (busy || present === undefined) return;
    if (
      method === "PUT" &&
      (!file ||
        file.type !== "application/pdf" ||
        file.size > 5 * 1024 * 1024 ||
        !file.size)
    ) {
      setError("Choose a PDF up to 5 MB.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const r = await client.request(path, {
        method,
        ...(method === "PUT" && file ? { body: file } : {}),
      });
      if (!r.ok) throw Error();
      if (method === "GET") {
        if (r.headers.get("content-type")?.split(";")[0] !== "application/pdf")
          throw Error();
        const url = URL.createObjectURL(await r.blob()),
          a = document.createElement("a");
        a.href = url;
        a.download = "purchase-order.pdf";
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      } else {
        setFile(undefined);
        setPresent(method === "PUT");
      }
    } catch {
      setError(
        "File operation could not be confirmed. Check the attachment before retrying.",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!error && (present === undefined || (!present && !editable))) return null;
  return (
    <section className="history-notice" aria-label="Purchase order attachment">
      <h3>Purchase order</h3>
      {error && (
        <div role="alert">
          {error}{" "}
          <Button
            variant="secondary"
            onClick={() => {
              setPresent(undefined);
              setError("");
              setRefresh(refresh + 1);
            }}
          >
            Check attachment
          </Button>
        </div>
      )}
      <div className="history-actions">
        {present ? (
          <>
            <Button
              variant="secondary"
              unavailable={busy}
              onClick={() => void act("GET")}
            >
              Download PDF
            </Button>
            {editable && (
              <Button
                variant="danger"
                unavailable={busy}
                onClick={() => void act("DELETE")}
              >
                Remove PDF
              </Button>
            )}
          </>
        ) : (
          editable &&
          present === false && (
            <>
              <label className="field">
                Optional PDF up to 5 MB
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  disabled={busy}
                  onChange={(e) => setFile(e.target.files?.[0])}
                />
              </label>
              <Button
                unavailable={!file || busy}
                onClick={() => void act("PUT")}
              >
                Upload PDF
              </Button>
            </>
          )
        )}
      </div>
      <p role="status">
        {busy ? "Checking file..." : present ? "PDF attached" : ""}
      </p>
    </section>
  );
}
