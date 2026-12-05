import { createRequire } from "node:module";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import PDFDocument from "pdfkit";
import { env } from "../env.js";
import { formatQepik, fromQepik } from "./money.js";
import { formatAzDate } from "./dates.js";
import { amountInWords } from "./words.js";

const require = createRequire(import.meta.url);

/** Candidate TTF fonts; the first one that actually contains "ə" wins. */
const RUNTIME_DIR = dirname(fileURLToPath(import.meta.url));

const CANDIDATES = [
  env.pdfFontPath,
  // Bundled with the repository: serverless hosts (Vercel) have no system fonts.
  resolve(process.cwd(), "assets/fonts/DejaVuSans.ttf"),
  resolve(RUNTIME_DIR, "../../../assets/fonts/DejaVuSans.ttf"),
  "C:/Windows/Fonts/segoeui.ttf",
  "C:/Windows/Fonts/arial.ttf",
  "C:/Windows/Fonts/tahoma.ttf",
  "C:/Windows/Fonts/calibri.ttf",
  "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
  "/usr/share/fonts/dejavu/DejaVuSans.ttf",
  "/System/Library/Fonts/Supplemental/Arial.ttf",
].filter(Boolean) as string[];

let cachedFont: string | null | undefined;

interface FontkitModule {
  openSync: (path: string) => { hasGlyphForCodePoint?: (cp: number) => boolean };
}

export function resolvePdfFont(): string | null {
  if (cachedFont !== undefined) return cachedFont;
  let fontkit: FontkitModule | null;
  try {
    fontkit = require("fontkit") as FontkitModule;
  } catch {
    fontkit = null;
  }
  for (const path of CANDIDATES) {
    if (!existsSync(path)) continue;
    if (fontkit) {
      try {
        const font = fontkit.openSync(path) as { hasGlyphForCodePoint?: (cp: number) => boolean };
        if (font.hasGlyphForCodePoint && !font.hasGlyphForCodePoint(0x259)) continue;
      } catch {
        continue;
      }
    }
    cachedFont = path;
    return cachedFont;
  }
  cachedFont = null;
  return cachedFont;
}

export class PdfBuilder {
  doc: PDFKit.PDFDocument;
  font: string | null;

  constructor(options?: PDFKit.PDFDocumentOptions) {
    this.doc = new PDFDocument({ size: "A4", margin: 48, ...options });
    this.font = resolvePdfFont();
    if (this.font) this.doc.registerFont("body", this.font);
    else this.doc.font("Helvetica");
    this.doc.font(this.font ? "body" : "Helvetica");
  }

  text(value: string, size = 10, color = "#141B34"): this {
    this.doc.fontSize(size).fillColor(color).text(value);
    return this;
  }

  row(left: string, right: string, size = 10): this {
    const width = this.doc.page.width - this.doc.page.margins.left - this.doc.page.margins.right;
    const y = this.doc.y;
    this.doc.fontSize(size).fillColor("#141B34").text(left, this.doc.page.margins.left, y, { width: width * 0.62 });
    this.doc.fontSize(size).fillColor("#141B34").text(right, this.doc.page.margins.left, y, {
      width,
      align: "right",
    });
    this.doc.moveDown(0.3);
    return this;
  }

  async toBuffer(): Promise<Buffer> {
    const doc = this.doc;
    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      doc.on("data", (chunk: Buffer) => chunks.push(chunk));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      doc.end();
    });
  }
}

export interface InvoicePdfInput {
  seller: { name: string; voen: string; address: string };
  buyer: { name: string; voen: string; address: string };
  invoice: {
    kind: string;
    series: string;
    number: string;
    issued_at: string;
    operation_date: string;
    note: string;
    net_total: number;
    vat_total: number;
    gross_total: number;
  };
  lines: {
    ordinal: number;
    description: string;
    code: string;
    unit: string;
    qty: number;
    unit_price: number;
    net: number;
    vat_rate: number;
    vat_amount: number;
    gross: number;
  }[];
}

const KIND_LABEL: Record<string, string> = {
  default: "Malın (işin, xidmətin) təqdim edilməsi",
  advance: "Alınmış avans ödənişi",
  credit: "Dəqiqləşdirilmiş (kredit) qaimə",
};

export async function renderInvoicePdf(input: InvoicePdfInput): Promise<Buffer> {
  const pdf = new PdfBuilder();
  const { doc } = pdf;
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;

  pdf.text("ELEKTRON QAİMƏ-FAKTURA", 16, "#111A36");
  pdf.text(KIND_LABEL[input.invoice.kind] ?? KIND_LABEL.default, 9, "#6B7385");
  doc.moveDown(0.8);
  pdf.text(`Seriya ${input.invoice.series}  № ${input.invoice.number}`, 12);
  pdf.text(`Verilmə tarixi: ${formatAzDate(input.invoice.issued_at)}`, 9, "#6B7385");
  pdf.text(`Əməliyyat tarixi: ${formatAzDate(input.invoice.operation_date)}`, 9, "#6B7385");
  doc.moveDown(1);

  doc.roundedRect(left, doc.y, width, 72, 6).strokeColor("#E8EAF2").stroke();
  const boxY = doc.y + 10;
  doc.fontSize(9).fillColor("#6B7385").text("GÖNDƏRƏN", left + 12, boxY);
  doc.fontSize(10).fillColor("#141B34").text(`${input.seller.name} · VÖEN ${input.seller.voen}`, left + 12, boxY + 14);
  doc.fontSize(8).fillColor("#6B7385").text(input.seller.address || "—", left + 12, boxY + 28, { width: width / 2 - 24 });
  doc.fontSize(9).fillColor("#6B7385").text("ALICI", left + width / 2 + 8, boxY);
  doc
    .fontSize(10)
    .fillColor("#141B34")
    .text(`${input.buyer.name} · VÖEN ${input.buyer.voen}`, left + width / 2 + 8, boxY + 14);
  doc
    .fontSize(8)
    .fillColor("#6B7385")
    .text(input.buyer.address || "—", left + width / 2 + 8, boxY + 28, { width: width / 2 - 24 });
  doc.y = boxY + 66;
  doc.moveDown(1);

  const columns = [
    { key: "ordinal", label: "№", width: 24, align: "left" as const },
    { key: "description", label: "Malın (işin, xidmətin) adı", width: 190, align: "left" as const },
    { key: "code", label: "Kod", width: 60, align: "left" as const },
    { key: "unit", label: "Vahid", width: 46, align: "left" as const },
    { key: "qty", label: "Miqdar", width: 46, align: "right" as const },
    { key: "unit_price", label: "Qiymət", width: 62, align: "right" as const },
    { key: "vat_rate", label: "ƏDV %", width: 38, align: "right" as const },
    { key: "gross", label: "Yekun", width: 70, align: "right" as const },
  ];

  let x = left;
  const headerY = doc.y;
  doc.fontSize(8).fillColor("#6B7385");
  for (const column of columns) {
    doc.text(column.label, x, headerY, { width: column.width, align: column.align });
    x += column.width;
  }
  doc.moveDown(0.6);
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor("#E8EAF2").stroke();
  doc.moveDown(0.3);

  for (const line of input.lines) {
    const rowY = doc.y;
    x = left;
    const values: Record<string, string> = {
      ordinal: String(line.ordinal),
      description: line.description,
      code: line.code || "—",
      unit: line.unit,
      qty: String(line.qty),
      unit_price: formatQepik(line.unit_price),
      vat_rate: String(line.vat_rate),
      gross: formatQepik(line.gross),
    };
    doc.fontSize(8).fillColor("#141B34");
    for (const column of columns) {
      doc.text(values[column.key] ?? "", x, rowY, { width: column.width, align: column.align });
      x += column.width;
    }
    doc.y = rowY + 16;
  }

  doc.moveDown(0.6);
  doc.moveTo(left, doc.y).lineTo(left + width, doc.y).strokeColor("#E8EAF2").stroke();
  doc.moveDown(0.6);
  pdf.row("ƏDV-siz cəmi", `${formatQepik(input.invoice.net_total)} AZN`);
  pdf.row("ƏDV məbləği", `${formatQepik(input.invoice.vat_total)} AZN`);
  pdf.row("Yekun məbləğ", `${formatQepik(input.invoice.gross_total)} AZN`, 12);
  doc.moveDown(0.5);
  pdf.text(`Yazı ilə: ${amountInWords(input.invoice.gross_total)}`, 9, "#6B7385");
  if (input.invoice.note) {
    doc.moveDown(0.6);
    pdf.text(`Qeyd: ${input.invoice.note}`, 9, "#6B7385");
  }

  doc.moveDown(1.2);
  pdf.text(
    "Bu sənəd BizVision AI tərəfindən hazırlanmışdır. Rəsmi qüvvə üçün ASAN İmza/SİMA ilə imzalanaraq DVX portalına yüklənməlidir.",
    8,
    "#6B7385",
  );
  return pdf.toBuffer();
}

export interface ReportPdfInput {
  orgName: string;
  voen: string;
  monthLabel: string;
  summary: { label: string; value: string }[];
  products: { name: string; qty: number; revenue: string; profit: string }[];
  obligations: { title: string; dueDate: string; amount: string }[];
  recommendations: { title: string; action: string }[];
}

export async function renderMonthlyReportPdf(input: ReportPdfInput): Promise<Buffer> {
  const pdf = new PdfBuilder();
  const { doc } = pdf;

  pdf.text("BizVision AI — Aylıq fəaliyyət hesabatı", 18, "#111A36");
  pdf.text(`${input.orgName} · VÖEN ${input.voen}`, 10, "#6B7385");
  pdf.text(input.monthLabel, 10, "#6B7385");
  doc.moveDown(1.2);

  pdf.text("Maliyyə xülasəsi", 13);
  doc.moveDown(0.4);
  for (const item of input.summary) pdf.row(item.label, item.value);

  doc.moveDown(1);
  pdf.text("Məhsullar üzrə nəticə", 13);
  doc.moveDown(0.4);
  if (!input.products.length) pdf.text("Bu dövrdə satış qeydi yoxdur.", 9, "#6B7385");
  for (const product of input.products.slice(0, 15)) {
    pdf.row(
      `${product.name} — ${product.qty} ədəd`,
      `gəlir ${product.revenue} · mənfəət ${product.profit}`,
      9,
    );
  }

  doc.moveDown(1);
  pdf.text("Yaxınlaşan vergi öhdəlikləri", 13);
  doc.moveDown(0.4);
  if (!input.obligations.length) pdf.text("Yaxınlaşan öhdəlik yoxdur.", 9, "#6B7385");
  for (const item of input.obligations) {
    pdf.row(`${item.title} · ${item.dueDate}`, item.amount, 9);
  }

  doc.moveDown(1);
  pdf.text("AI tövsiyələri", 13);
  doc.moveDown(0.4);
  if (!input.recommendations.length) pdf.text("Tövsiyə yoxdur.", 9, "#6B7385");
  for (const item of input.recommendations) {
    pdf.text(`• ${item.title}`, 9);
    pdf.text(`  ${item.action}`, 9, "#6B7385");
  }

  doc.moveDown(1.4);
  pdf.text(
    "Rəqəmlər sistemdə qeydə alınmış satış və xərc məlumatları əsasında hesablanmışdır. Hesabat məsləhət xarakteri daşıyır.",
    8,
    "#6B7385",
  );
  return pdf.toBuffer();
}

export { fromQepik };
