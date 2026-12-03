import { describe, expect, it } from "vitest";
import { XMLParser, XMLValidator } from "fast-xml-parser";
import {
  buildInvoiceXml,
  escapeXml,
  invoiceXmlFilename,
  reconcileInvoice,
  validateInvoiceXml,
} from "../src/modules/invoices/xml";
import { amountInWords, numberToWordsAz } from "../src/lib/words";

const base = {
  kind: "default",
  series: "BVA",
  number: "000123",
  issuedAt: "2026-11-20",
  operationDate: "2026-11-20",
  currency: "AZN",
  note: "Test qaimə",
  seller: { name: 'Caspian Retail MMC & Co <test>', voen: "1301234561", address: "Bakı" },
  buyer: { name: "Araz Market MMC", voen: "1502381671", address: "Bakı" },
  lines: [
    {
      ordinal: 1,
      description: "Simsiz qulaqcıq",
      code: "EL-1001",
      unit: "ədəd",
      qty: 2,
      unitPrice: 8900,
      net: 17800,
      vatRate: 18,
      vatAmount: 3204,
      gross: 21004,
    },
  ],
  netTotal: 17800,
  vatTotal: 3204,
  grossTotal: 21004,
};

describe("amount in words", () => {
  it("writes Azerbaijani numbers", () => {
    expect(numberToWordsAz(0)).toBe("sıfır");
    expect(numberToWordsAz(21)).toBe("iyirmi bir");
    expect(numberToWordsAz(100)).toBe("yüz");
    expect(numberToWordsAz(245)).toBe("iki yüz qırx beş");
    expect(numberToWordsAz(1000)).toBe("min");
    expect(numberToWordsAz(21004)).toBe("iyirmi bir min dörd");
  });

  it("writes manat and qəpik", () => {
    expect(amountInWords(21004)).toBe("iki yüz on manat 04 qəpik");
    expect(amountInWords(500000)).toBe("beş min manat 00 qəpik");
  });
});

describe("e-qaimə XML", () => {
  it("escapes special characters", () => {
    expect(escapeXml('a & b < c > "d" \'e\'')).toBe("a &amp; b &lt; c &gt; &quot;d&quot; &apos;e&apos;");
  });

  it("produces a well-formed document with the required fields", () => {
    const xml = buildInvoiceXml(base);
    expect(xml.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>")).toBe(true);
    expect(xml).toContain("<Series>BVA</Series>");
    expect(xml).toContain("<Number>000123</Number>");
    expect(xml).toContain("<Voen>1301234561</Voen>");
    expect(xml).toContain("<Name>Caspian Retail MMC &amp; Co &lt;test&gt;</Name>");
    expect(xml).toContain("<NetTotal>178.00</NetTotal>");
    expect(xml).toContain("<VatTotal>32.04</VatTotal>");
    expect(xml).toContain("<GrossTotal>210.04</GrossTotal>");
    expect(xml).toContain("manat");
    expect(validateInvoiceXml(xml)).toEqual([]);
  });

  it("reports arithmetic mismatches", () => {
    const xml = buildInvoiceXml({ ...base, grossTotal: 21000 });
    expect(validateInvoiceXml(xml)).toContain("Yekunlar uyğun deyil (xalis + ƏDV ≠ ümumi)");
  });

  it("uses the correct type code for advance invoices", () => {
    expect(buildInvoiceXml({ ...base, kind: "advance" })).toContain("<Type>advanceInvoice</Type>");
    expect(buildInvoiceXml({ ...base, kind: "credit" })).toContain("<Type>creditInvoice</Type>");
  });
});

describe("e-qaimə XML structure", () => {
  // parseTagValue: false keeps text verbatim, so leading zeros in the invoice
  // number are not coerced into 123.
  const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", parseTagValue: false });

  it("is well-formed according to a real XML validator", () => {
    expect(XMLValidator.validate(buildInvoiceXml(base))).toBe(true);
  });

  it("parses back to the values taken from the invoice row and lines", () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const doc = parser.parse(buildInvoiceXml(base)) as any;
    const root = doc.eQaime;

    expect(root.Document.Series).toBe("BVA");
    expect(root.Document.Number).toBe("000123");
    expect(root.Document.IssueDate).toBe("2026-11-20");
    expect(root.Document.Currency).toBe("AZN");
    expect(root.Seller.Voen).toBe("1301234561");
    expect(root.Seller.Name).toBe("Caspian Retail MMC & Co <test>");
    expect(root.Buyer.Voen).toBe("1502381671");

    const line = Array.isArray(root.Lines.Line) ? root.Lines.Line[0] : root.Lines.Line;
    expect(line.Description).toBe("Simsiz qulaqcıq");
    expect(Number(line.Quantity)).toBe(2);
    expect(Number(line.UnitPrice)).toBe(89);
    expect(Number(line.Net)).toBe(178);
    expect(Number(line.VatRate)).toBe(18);
    expect(Number(line.VatAmount)).toBe(32.04);
    expect(Number(line.Gross)).toBe(210.04);

    expect(Number(root.Totals.NetTotal)).toBe(178);
    expect(Number(root.Totals.VatTotal)).toBe(32.04);
    expect(Number(root.Totals.GrossTotal)).toBe(210.04);
  });

  it("keeps every line and the VAT summary", () => {
    const twoLines = {
      ...base,
      lines: [
        base.lines[0],
        {
          ...base.lines[0],
          ordinal: 2,
          description: "USB-C Hub",
          qty: 1,
          unitPrice: 5900,
          net: 5900,
          vatAmount: 1062,
          gross: 6962,
        },
      ],
      netTotal: 23700,
      vatTotal: 4266,
      grossTotal: 27966,
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const doc = parser.parse(buildInvoiceXml(twoLines)) as any;
    expect(doc.eQaime.Lines.Line).toHaveLength(2);
    expect(Number(doc.eQaime.VatSummary.VatSummary.VatAmount)).toBe(42.66);
    expect(reconcileInvoice(twoLines)).toEqual([]);
  });

  it("derives the download filename from the invoice number", () => {
    expect(invoiceXmlFilename({ series: "BVA", number: "000006", issued_at: "2026-12-03" })).toBe(
      "BVA-2026-000006.xml",
    );
  });
});

describe("invoice reconciliation", () => {
  it("accepts rows that the money helpers reproduce", () => {
    expect(reconcileInvoice(base)).toEqual([]);
  });

  it("reports a line whose VAT was not computed with the tax rules", () => {
    const tampered = { ...base, lines: [{ ...base.lines[0], vatAmount: 3000 }] };
    expect(reconcileInvoice(tampered).join(" ")).toContain("Sətir 1: ƏDV 3000 qəpik, hesablanmış 3204 qəpik");
  });

  it("reports totals that do not add up", () => {
    const problems = reconcileInvoice({ ...base, grossTotal: 21000 });
    expect(problems.join(" ")).toContain("xalis + ƏDV = 21004 qəpik");
  });
});
