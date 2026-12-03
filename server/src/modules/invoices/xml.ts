/**
 * Canonical e-qaimə (e-VHF) XML.
 *
 * The State Tax Service publishes its XSD as a downloadable archive; the field
 * set below follows Tax Code art. 71-1 and Cabinet Decision No. 89 §2.3.
 * Element names are the documented canonical ones and MUST be mapped onto the
 * downloaded XSD before submission — see `SCHEMA_NOTE`.
 *
 * Field mapping used by this serializer:
 *   TM 71-1.3 — qaimənin verilmə tarixi ................... /eQaime/Document/IssueDate
 *   TM 71-1.3 — seriya və nömrə .......................... /eQaime/Document/Series, /Number
 *   TM 71-1.3 — qaimənin növü ............................ /eQaime/Document/Type
 *   TM 71-1.3 — göndərənin VÖEN-i və adı ................. /eQaime/Seller/Voen, /Name
 *   TM 71-1.3 — qəbul edənin VÖEN-i və adı ............... /eQaime/Buyer/Voen, /Name
 *   TM 71-1.3 — malın adı, kodu, ölçü vahidi, miqdarı .... /eQaime/Lines/Line/*
 *   TM 71-1.3 — ƏDV-siz dəyər, ƏDV məbləği, yekun ....... /eQaime/Lines/Line/{Net,VatAmount,Gross}
 *   TM 71-1.3 — yekun məbləğ (rəqəm və yazı ilə) ......... /eQaime/Totals/{GrossTotal,GrossInWords}
 *   NK 89 §2.3 — ƏDV dərəcəsi üzrə cəmlər ................ /eQaime/VatSummary
 *   NK 89 §2.3 — imza edən məsul şəxslər ................. /eQaime/Signatories
 *   TM 71-1.1.3-2 — əməliyyat tarixi ..................... /eQaime/Document/OperationDate
 */

import { fromQepik, percent, roundHalfUp } from "../../lib/money.js";
import { amountInWords } from "../../lib/words.js";

export const SCHEMA_NOTE =
  "Bu, DVX e-qaimə XSD-sinə uyğunlaşdırılmalı kanonik XML-dir. Yükləməzdən əvvəl e-taxes.gov.az saytından cari XSD ilə yoxlayın və ASAN İmza/SİMA ilə imzalayın.";

export interface InvoiceParty {
  name: string;
  voen: string;
  address?: string;
}

export interface InvoiceLineInput {
  ordinal: number;
  description: string;
  code: string;
  unit: string;
  qty: number;
  unitPrice: number;
  net: number;
  vatRate: number;
  vatAmount: number;
  gross: number;
}

export interface InvoiceXmlInput {
  kind: string;
  series: string;
  number: string;
  issuedAt: string;
  operationDate: string;
  currency: string;
  note: string;
  basis?: string;
  seller: InvoiceParty;
  buyer: InvoiceParty;
  lines: InvoiceLineInput[];
  netTotal: number;
  vatTotal: number;
  grossTotal: number;
  director?: string;
  accountant?: string;
  originalInvoiceRef?: string | null;
}

export function escapeXml(value: string | number | null | undefined): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function money(qepik: number): string {
  return fromQepik(qepik).toFixed(2);
}

function qtyText(qty: number): string {
  return Number.isInteger(qty) ? String(qty) : qty.toFixed(3);
}

export const INVOICE_KINDS: Record<string, string> = {
  default: "defaultInvoice",
  advance: "advanceInvoice",
  credit: "creditInvoice",
};

/** Download filename, e.g. `BVA-2026-000006.xml`. */
export function invoiceXmlFilename(invoice: { series: string; number: string; issued_at: string }): string {
  const year = (invoice.issued_at || "").slice(0, 4) || String(new Date().getUTCFullYear());
  const safeNumber = String(invoice.number ?? "").replace(/[^0-9A-Za-z_-]/g, "");
  const safeSeries = (invoice.series || "BVA").replace(/[^0-9A-Za-z_-]/g, "") || "BVA";
  return `${safeSeries}-${year}-${safeNumber}.xml`;
}

/**
 * Recomputes every line and the totals with the shared money helpers (the same
 * rules the invoice was created with) and reports what does not reconcile.
 * The exporter refuses to write a document whose figures disagree with the rows.
 */
export function reconcileInvoice(input: InvoiceXmlInput): string[] {
  const problems: string[] = [];
  let net = 0;
  let vat = 0;

  for (const line of input.lines) {
    const expectedNet = roundHalfUp(line.qty * line.unitPrice);
    const expectedVat = percent(expectedNet, line.vatRate);
    const expectedGross = expectedNet + expectedVat;
    if (expectedNet !== line.net) {
      problems.push(`Sətir ${line.ordinal}: xalis ${line.net} qəpik, hesablanmış ${expectedNet} qəpik`);
    }
    if (expectedVat !== line.vatAmount) {
      problems.push(`Sətir ${line.ordinal}: ƏDV ${line.vatAmount} qəpik, hesablanmış ${expectedVat} qəpik`);
    }
    if (expectedGross !== line.gross) {
      problems.push(`Sətir ${line.ordinal}: cəm ${line.gross} qəpik, hesablanmış ${expectedGross} qəpik`);
    }
    net += line.net;
    vat += line.vatAmount;
  }

  if (net !== input.netTotal) problems.push(`Ümumi xalis ${input.netTotal} qəpik, sətirlərin cəmi ${net} qəpik`);
  if (vat !== input.vatTotal) problems.push(`Ümumi ƏDV ${input.vatTotal} qəpik, sətirlərin cəmi ${vat} qəpik`);
  if (input.grossTotal !== input.netTotal + input.vatTotal) {
    problems.push(
      `Ümumi məbləğ ${input.grossTotal} qəpik, xalis + ƏDV = ${input.netTotal + input.vatTotal} qəpik`,
    );
  }
  return problems;
}

export function buildInvoiceXml(input: InvoiceXmlInput): string {
  const lines = input.lines
    .slice()
    .sort((a, b) => a.ordinal - b.ordinal)
    .map(
      (line) => `    <Line no="${line.ordinal}">
      <Ordinal>${line.ordinal}</Ordinal>
      <Description>${escapeXml(line.description)}</Description>
      <Code>${escapeXml(line.code)}</Code>
      <Unit>${escapeXml(line.unit)}</Unit>
      <Quantity>${qtyText(line.qty)}</Quantity>
      <UnitPrice>${money(line.unitPrice)}</UnitPrice>
      <Net>${money(line.net)}</Net>
      <VatRate>${line.vatRate}</VatRate>
      <VatAmount>${money(line.vatAmount)}</VatAmount>
      <Gross>${money(line.gross)}</Gross>
    </Line>`,
    )
    .join("\n");

  const vatByRate = new Map<number, number>();
  for (const line of input.lines) {
    vatByRate.set(line.vatRate, (vatByRate.get(line.vatRate) ?? 0) + line.vatAmount);
  }
  const vatSummary = [...vatByRate.entries()]
    .map(
      ([rate, amount]) =>
        `    <VatSummary rate="${rate}"><VatRate>${rate}</VatRate><VatAmount>${money(amount)}</VatAmount></VatSummary>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<eQaime xmlns="urn:az:taxes:eqaime:canonical" version="1.0">
  <Document>
    <Type>${INVOICE_KINDS[input.kind] ?? "defaultInvoice"}</Type>
    <Series>${escapeXml(input.series)}</Series>
    <Number>${escapeXml(input.number)}</Number>
    <IssueDate>${input.issuedAt}</IssueDate>
    <OperationDate>${input.operationDate}</OperationDate>
    <Currency>${escapeXml(input.currency)}</Currency>
    <Basis>${escapeXml(input.basis ?? "")}</Basis>
    <Comment>${escapeXml(input.note)}</Comment>
    <OriginalInvoice>${escapeXml(input.originalInvoiceRef ?? "")}</OriginalInvoice>
  </Document>
  <Seller>
    <Voen>${escapeXml(input.seller.voen)}</Voen>
    <Name>${escapeXml(input.seller.name)}</Name>
    <Address>${escapeXml(input.seller.address ?? "")}</Address>
  </Seller>
  <Buyer>
    <Voen>${escapeXml(input.buyer.voen)}</Voen>
    <Name>${escapeXml(input.buyer.name)}</Name>
    <Address>${escapeXml(input.buyer.address ?? "")}</Address>
  </Buyer>
  <Lines>
${lines}
  </Lines>
  <VatSummary>
${vatSummary}
  </VatSummary>
  <Totals>
    <NetTotal>${money(input.netTotal)}</NetTotal>
    <VatTotal>${money(input.vatTotal)}</VatTotal>
    <GrossTotal>${money(input.grossTotal)}</GrossTotal>
    <GrossInWords>${escapeXml(amountInWords(input.grossTotal))}</GrossInWords>
  </Totals>
  <Signatories>
    <Director>${escapeXml(input.director ?? "")}</Director>
    <ChiefAccountant>${escapeXml(input.accountant ?? "")}</ChiefAccountant>
  </Signatories>
  <GeneratedBy>BizVision AI</GeneratedBy>
  <SchemaNote>${escapeXml(SCHEMA_NOTE)}</SchemaNote>
</eQaime>
`;
}

/** Structural + arithmetic validation used by the API and the tests. */
export function validateInvoiceXml(xml: string): string[] {
  const problems: string[] = [];
  if (!xml.startsWith("<?xml")) problems.push("XML bəyanatı yoxdur");
  if (!xml.includes("<eQaime")) problems.push("Kök element (eQaime) yoxdur");
  const gross = Number(/<GrossTotal>([\d.]+)<\/GrossTotal>/.exec(xml)?.[1] ?? "0");
  const net = Number(/<NetTotal>([\d.]+)<\/NetTotal>/.exec(xml)?.[1] ?? "0");
  const vat = Number(/<VatTotal>([\d.]+)<\/VatTotal>/.exec(xml)?.[1] ?? "0");
  if (Math.abs(net + vat - gross) > 0.011) problems.push("Yekunlar uyğun deyil (xalis + ƏDV ≠ ümumi)");
  if (!/<Voen>[^<]+<\/Voen>/.test(xml)) problems.push("Satıcı VÖEN-i yoxdur");
  if (!/<GrossInWords>[^<]+<\/GrossInWords>/.test(xml)) problems.push("Məbləğ yazı ilə göstərilməyib");
  return problems;
}
