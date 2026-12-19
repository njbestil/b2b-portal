import type { HistoryClient, HistoryDetail } from "./api";
import { PDFDocument, StandardFonts, rgb, type PDFPage } from "pdf-lib";

const ink = rgb(0.08, 0.16, 0.16),
  green = rgb(0.04, 0.39, 0.34),
  pale = rgb(0.92, 0.97, 0.95);
const width = 595,
  height = 842,
  left = 40,
  right = 555;

// Fetch on every download to recheck membership and order scope even for a cached drawer.
export async function confirmationPdf(
  client: Pick<HistoryClient, "find">,
  id: string,
  signal: AbortSignal,
) {
  const { order } = await client.find(id, signal);
  signal.throwIfAborted();
  if (order.id !== id || !order.snapshot)
    throw new Error("Submission evidence unavailable");
  return render(order, order.snapshot);
}
async function render(
  order: HistoryDetail,
  s: NonNullable<HistoryDetail["snapshot"]>,
) {
  const doc = await PDFDocument.create();
  doc.setTitle("Order confirmation");
  const regular = await doc.embedFont(StandardFonts.Helvetica),
    strong = await doc.embedFont(StandardFonts.HelveticaBold);
  let page: PDFPage,
    y = 0;
  const next = () => {
    page = doc.addPage([width, height]);
    page.drawRectangle({ x: 0, y: height - 8, width, height: 8, color: green });
    page.drawText("GULF PROVISION    /    ORDER CONFIRMATION", {
      x: left,
      y: 797,
      font: strong,
      size: 11,
      color: green,
    });
    page.drawText(order.id, {
      x: left,
      y: 777,
      font: regular,
      size: 9,
      color: ink,
    });
    page.drawLine({
      start: { x: left, y: 51 },
      end: { x: right, y: 51 },
      color: pale,
      thickness: 2,
    });
    page.drawText(
      "Submission record only. This is not a tax invoice or an ERP acceptance.",
      { x: left, y: 31, font: regular, size: 9, color: ink },
    );
    page.drawText(String(doc.getPageCount()), {
      x: 535,
      y: 31,
      font: strong,
      size: 10,
      color: green,
    });
    y = 742;
  };
  const room = (need: number) => {
    if (y - need < 55) next();
  };
  async function line(value: string, size = 11, bold = false) {
    const font = bold ? strong : regular,
      color = bold ? green : ink;
    // Standard PDF fonts cover Latin text. Preserve other scripts with the browser's shaping and fallback fonts.
    const unicode = Array.from(value).some(
      (ch) => !font.getCharacterSet().includes(ch.codePointAt(0)!),
    );
    const canvas = unicode ? document.createElement("canvas") : null;
    const ctx = canvas?.getContext("2d");
    if (canvas && !ctx) throw new Error("Missing font renderer");
    if (ctx) ctx.font = (bold ? "bold " : "") + size + "px Arial";
    const measure = (v: string) =>
      ctx ? ctx.measureText(v).width : font.widthOfTextAtSize(v, size);
    async function draw(v: string) {
      room(size + 7);
      if (canvas && ctx) {
        canvas.width = 3 * (right - left);
        canvas.height = 3 * (size + 7);
        ctx.scale(3, 3);
        ctx.font = (bold ? "bold " : "") + size + "px Arial";
        ctx.fillStyle = bold ? "#0a6357" : "#142929";
        ctx.fillText(v, 0, size + 1);
        page.drawImage(await doc.embedPng(canvas.toDataURL()), {
          x: left,
          y: y - 6,
          width: right - left,
          height: size + 7,
        });
      } else page.drawText(v, { x: left, y, size, font, color });
      y -= size + 7;
    }
    let buffer = "";
    for (const c of value.replace(/[\r\n\t]/g, " ")) {
      if (measure(buffer + c) > right - left) {
        await draw(buffer);
        buffer = "";
      }
      buffer += c;
    }
    if (buffer) await draw(buffer);
  }
  next();
  await line(order.number, 19, true);
  await line("Submitted " + s.submittedAt + "   /   " + s.submittedBy);
  y -= 12;
  await line("DELIVERY", 10, true);
  await line(s.delivery.label + "  /  " + s.delivery.line1);
  const contact = [s.delivery.contactName, s.delivery.contactPhone]
    .filter(Boolean)
    .join("  /  ");
  if (contact) await line(contact);
  y -= 12;
  await line("ITEMS AT SUBMISSION   /   " + s.currency, 10, true);
  for (const [i, item] of s.items.entries()) {
    room(56);
    await line(i + 1 + ".  " + item.name + "  /  " + item.sku, 11, true);
    await line(
      item.quantity +
        " " +
        item.uom +
        "   x   " +
        item.unitPrice +
        "   =   " +
        s.currency +
        " " +
        item.lineTotal,
    );
    y -= 10;
  }
  room(62);
  page!.drawRectangle({
    x: left - 8,
    y: y - 31,
    width: right - left + 16,
    height: 45,
    color: pale,
  });
  y -= 14;
  await line("Order total     " + s.currency + " " + s.total, 14, true);
  return doc.save();
}
