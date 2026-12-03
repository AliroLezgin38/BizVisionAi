import { Router } from "express";
import { randomUUID } from "node:crypto";
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from "docx";
import { z } from "zod";
import type { Db } from "../db/client.js";
import { handler, parse, notFound, badRequest, conflict, pageParams } from "../lib/http.js";
import { requireOrg, requireRole, audit } from "../lib/auth.js";
import { nowIso, todayIso, formatAzDate, isValidIso } from "../lib/dates.js";
import { percent, toQepik, formatQepik } from "../lib/money.js";
import { getProfile, nextInvoiceNumber } from "../lib/store.js";
import { renderInvoicePdf, PdfBuilder } from "../lib/pdf.js";
import {
  buildInvoiceXml,
  invoiceXmlFilename,
  reconcileInvoice,
  SCHEMA_NOTE,
  INVOICE_KINDS,
  type InvoiceXmlInput,
} from "../modules/invoices/xml.js";

export const DEFAULT_TEMPLATES = [
  {
    code: "sale_goods",
    name: "Satış müqaviləsi (malların təqdim edilməsi)",
    legalRef: "Mülki Məcəllə m. 389, 570",
    body: `# SATIŞ MÜQAVİLƏSİ № {{muqavile_nomresi}}

**Tarix:** {{tarix}}
**Yer:** {{yer}}

**SATICI:** {{satici}} (VÖEN: {{satici_voen}}), ünvan: {{satici_unvan}}
**ALICI:** {{alici}} (VÖEN: {{alici_voen}}), ünvan: {{alici_unvan}}

## 1. Müqavilənin predmeti
1.1. Satıcı aşağıdakı malı alıcıya təqdim etməyi, alıcı isə qəbul edib ödəniş etməyi öhdəsinə götürür: {{predmet}}.
1.2. Malın miqdarı, çeşidi və keyfiyyəti tərəflərin razılaşdırdığı spesifikasiyaya uyğun müəyyən edilir.

## 2. Qiymət və ödəniş qaydası
2.1. Müqavilənin ümumi məbləği {{mebleg}} AZN təşkil edir{{edv_qeyd}}.
2.2. Ödəniş {{odenis_seraiti}} qaydasında həyata keçirilir.
2.3. Ödəniş bank köçürməsi ilə aparılır; hər ödəniş üzrə tərəflər elektron qaimə-faktura ilə rəsmiləşdirmə aparırlar.

## 3. Təqdimat müddəti
3.1. Mal {{muddet}} ərzində təqdim edilir.
3.2. Təqdimat tarixi tərəflərin imzaladığı təhvil-təslim aktı ilə təsdiqlənir.

## 4. Tərəflərin hüquq və vəzifələri
4.1. Satıcı malı müqavilədə göstərilən keyfiyyətdə təqdim etməyə borcludur.
4.2. Alıcı malı qəbul etdikdən sonra müəyyən edilmiş müddətdə ödənişi həyata keçirməyə borcludur.

## 5. Məsuliyyət
5.1. Öhdəliklərin icra edilməməsi halında tərəflər Azərbaycan Respublikasının Mülki Məcəlləsinə uyğun məsuliyyət daşıyırlar.
5.2. Gecikdirilmiş ödəniş üçün hər gün üçün {{gecikme_faiz}}% faiz tətbiq olunur.

## 6. Mübahisələrin həlli
6.1. Mübahisələr ilk növbədə danışıqlar yolu ilə həll edilir.
6.2. Razılıq əldə olunmadıqda mübahisə Azərbaycan Respublikasının məhkəmələrində baxılır.

## 7. Müqavilənin qüvvəyə minməsi
7.1. Müqavilə imzalandığı andan qüvvəyə minir və hər iki tərəf üçün məcburidir.
7.2. Müqavilə iki nüsxədə, Azərbaycan dilində tərtib olunur.

**SATICI:** ____________________  **ALICI:** ____________________`,
  },
  {
    code: "service",
    name: "Xidmət müqaviləsi",
    legalRef: "Mülki Məcəllə m. 389, 588",
    body: `# XİDMƏT MÜQAVİLƏSİ № {{muqavile_nomresi}}

**Tarix:** {{tarix}}
**Yer:** {{yer}}

**İCRAÇI:** {{satici}} (VÖEN: {{satici_voen}}), ünvan: {{satici_unvan}}
**SİFARİŞÇİ:** {{alici}} (VÖEN: {{alici_voen}}), ünvan: {{alici_unvan}}

## 1. Müqavilənin predmeti
1.1. İcraçı sifarişçiyə aşağıdakı xidmətləri göstərməyi öhdəsinə götürür: {{predmet}}.
1.2. Xidmətin həcmi və keyfiyyət tələbləri tərəflərin razılaşdırdığı texniki tapşırıqla müəyyən edilir.

## 2. Xidmətin qiyməti və ödəniş
2.1. Xidmətin ümumi dəyəri {{mebleg}} AZN təşkil edir{{edv_qeyd}}.
2.2. Ödəniş {{odenis_seraiti}} qaydasında aparılır.
2.3. Xidmət göstərildikdən sonra tərəflər akt imzalayır və elektron qaimə-faktura təqdim olunur.

## 3. Müddət
3.1. Xidmət {{muddet}} ərzində göstərilir.
3.2. Müntəzəm və daimi əsasda göstərilən xidmətlər üzrə elektron qaimə-faktura hər təqvim ayı üçün xidmətin göstərilməsinə başlanıldığı vaxt təqdim edilir (VM m. 71-1.1.3-2).

## 4. Tərəflərin öhdəlikləri
4.1. İcraçı xidməti peşəkar səviyyədə göstərməyə borcludur.
4.2. Sifarişçi zəruri məlumat və sənədləri vaxtında təqdim etməyə borcludur.

## 5. Məxfilik
5.1. Tərəflər müqavilə çərçivəsində əldə edilən məlumatların məxfiliyini qoruyurlar.

## 6. Məsuliyyət və mübahisələr
6.1. Tərəflər Azərbaycan Respublikasının qanunvericiliyinə uyğun məsuliyyət daşıyırlar.
6.2. Mübahisələr məhkəmə qaydasında həll olunur.

**İCRAÇI:** ____________________  **SİFARİŞÇİ:** ____________________`,
  },
  {
    code: "supply",
    name: "Təchizat müqaviləsi",
    legalRef: "Mülki Məcəllə m. 389, 570",
    body: `# TƏCHİZAT MÜQAVİLƏSİ № {{muqavile_nomresi}}

**Tarix:** {{tarix}}
**Yer:** {{yer}}

**TƏCHİZATÇI:** {{satici}} (VÖEN: {{satici_voen}}), ünvan: {{satici_unvan}}
**ALICI:** {{alici}} (VÖEN: {{alici_voen}}), ünvan: {{alici_unvan}}

## 1. Predmet
1.1. Təchizatçı alıcıya müntəzəm olaraq aşağıdakı malları təchiz etməyi öhdəsinə götürür: {{predmet}}.
1.2. Malların çeşidi, miqdarı və təchizat qrafiki əlavə razılaşmalarla müəyyən edilir.

## 2. Qiymət və ödəniş
2.1. Müqavilənin məbləği {{mebleg}} AZN təşkil edir{{edv_qeyd}}.
2.2. Ödəniş {{odenis_seraiti}} qaydasında həyata keçirilir.

## 3. Təchizat qaydası
3.1. Təchizat {{muddet}} ərzində aparılır.
3.2. Hər təchizat partiyası təhvil-təslim aktı və elektron qaimə-faktura ilə rəsmiləşdirilir.

## 4. Keyfiyyət
4.1. Mallar Azərbaycan Respublikasının texniki tənzimləmə tələblərinə uyğun olmalıdır.
4.2. Uyğunsuz mal 10 iş günü ərzində dəyişdirilir.

## 5. Məsuliyyət
5.1. Təchizatın gecikdirilməsi halında təchizatçı hər gün üçün müqavilə məbləğinin {{gecikme_faiz}}%-i həcmində penya ödəyir.
5.2. Digər məsələlər üzrə tərəflər AR Mülki Məcəlləsinə uyğun məsuliyyət daşıyırlar.

**TƏCHİZATÇI:** ____________________  **ALICI:** ____________________`,
  },
];

const CONTRACT_VARIABLES = [
  "muqavile_nomresi",
  "tarix",
  "yer",
  "satici",
  "satici_voen",
  "satici_unvan",
  "alici",
  "alici_voen",
  "alici_unvan",
  "predmet",
  "mebleg",
  "edv_qeyd",
  "odenis_seraiti",
  "muddet",
  "gecikme_faiz",
];

export function fillTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/g, (_match, key: string) => values[key] ?? `{{${key}}}`);
}

export function documentsRoutes(db: Db): Router {
  const router = Router();

  // ---------------- Contract templates ----------------
  router.get(
    "/contracts/templates",
    handler(async (req, res) => {
      requireOrg(req);
      const rows = await db.query(
        `SELECT id, code, name, status, version, legal_ref, updated_at FROM contract_templates ORDER BY name`,
      );
      res.json({ templates: rows, variables: CONTRACT_VARIABLES });
    }),
  );

  router.get(
    "/contracts/templates/:code",
    handler(async (req, res) => {
      requireOrg(req);
      const row = await db.one(
        `SELECT * FROM contract_templates WHERE code = $1 ORDER BY version DESC LIMIT 1`,
        [req.params.code],
      );
      if (!row) throw notFound("Şablon tapılmadı");
      res.json({ template: row, variables: CONTRACT_VARIABLES });
    }),
  );

  router.post(
    "/contracts/templates",
    handler(async (req, res) => {
      requireRole(req, "admin");
      const body = parse(
        z.object({
          code: z.string().min(2).max(60),
          name: z.string().min(2).max(200),
          body: z.string().min(20),
          legalRef: z.string().max(200).default(""),
        }),
        req.body,
      );
      const last = await db.one<{ version: number | null }>(
        `SELECT MAX(version) AS version FROM contract_templates WHERE code = $1`,
        [body.code],
      );
      const version = Number(last?.version ?? 0) + 1;
      const id = randomUUID();
      await db.query(
        `INSERT INTO contract_templates (id, code, name, body_md, variables, status, version, legal_ref, updated_at)
         VALUES ($1,$2,$3,$4,$5,'pending',$6,$7,$8)`,
        [id, body.code, body.name, body.body, JSON.stringify(CONTRACT_VARIABLES), version, body.legalRef, nowIso()],
      );
      res.status(201).json({ id, version, status: "pending" });
    }),
  );

  router.post(
    "/contracts/templates/:id/approve",
    handler(async (req, res) => {
      const auth = requireRole(req, "admin");
      await db.query(
        `UPDATE contract_templates SET status = 'approved', approved_by = $1, approved_at = $2 WHERE id = $3`,
        [auth.userId, nowIso(), req.params.id],
      );
      res.json({ ok: true });
    }),
  );

  router.get(
    "/contracts",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const rows = await db.query(
        `SELECT id, number, title, counterparty_name, amount, status, created_at
           FROM contracts WHERE org_id = $1 ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`,
        [auth.orgId],
      );
      const total = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM contracts WHERE org_id = $1`, [
        auth.orgId,
      ]);
      res.json({ contracts: rows, total: Number(total?.count ?? 0) });
    }),
  );

  router.post(
    "/contracts",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          templateCode: z.string().min(2),
          counterpartyId: z.string().optional(),
          amount: z.number().min(0).default(0),
          subject: z.string().max(400).default(""),
          paymentTerms: z.string().max(200).default("bank köçürməsi ilə 10 bank günü ərzində"),
          term: z.string().max(200).default("30 təqvim günü"),
          extra: z.record(z.string()).default({}),
        }),
        req.body,
      );
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      const template = await db.one<{ id: string; code: string; name: string; body_md: string; status: string }>(
        `SELECT id, code, name, body_md, status FROM contract_templates WHERE code = $1 ORDER BY version DESC LIMIT 1`,
        [body.templateCode],
      );
      if (!template) throw notFound("Şablon tapılmadı");
      if (template.status !== "approved") {
        throw badRequest("Bu şablon ekspert tərəfindən təsdiqlənməyib");
      }
      const counterparty = body.counterpartyId
        ? await db.one<{ name: string; voen: string }>(
            `SELECT name, voen FROM counterparties WHERE id = $1 AND org_id = $2`,
            [body.counterpartyId, auth.orgId],
          )
        : null;

      const count = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM contracts WHERE org_id = $1`, [
        auth.orgId,
      ]);
      const number = `BVM-${todayIso().slice(0, 4)}-${String(Number(count?.count ?? 0) + 1).padStart(4, "0")}`;
      const amountQepik = toQepik(body.amount);

      const values: Record<string, string> = {
        muqavile_nomresi: number,
        tarix: formatAzDate(todayIso()),
        yer: "Bakı",
        satici: profile.legal_name,
        satici_voen: profile.voen,
        satici_unvan: profile.address || "—",
        alici: counterparty?.name ?? "Qarşı tərəf",
        alici_voen: counterparty?.voen ?? "—",
        alici_unvan: "—",
        predmet: body.subject || "tərəflərin razılaşdırdığı mal və xidmətlər",
        mebleg: formatQepik(amountQepik),
        edv_qeyd: profile.tax_mode === "vat" ? " (ƏDV daxil)" : " (ƏDV-dən azad)",
        odenis_seraiti: body.paymentTerms,
        muddet: body.term,
        gecikme_faiz: "0.1",
        ...body.extra,
      };
      const rendered = fillTemplate(template.body_md, values);
      const id = randomUUID();
      await db.query(
        `INSERT INTO contracts (id, org_id, template_id, number, title, counterparty_id, counterparty_name, amount,
            variables, body_md, status, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'draft',$11,$12)`,
        [
          id,
          auth.orgId,
          template.id,
          number,
          template.name,
          body.counterpartyId ?? null,
          counterparty?.name ?? "",
          amountQepik,
          JSON.stringify(values),
          rendered,
          auth.userId,
          nowIso(),
        ],
      );
      await audit(db, req, "contract.create", "contract", id, { template: template.code });
      res.status(201).json({ id, number, body: rendered });
    }),
  );

  router.get(
    "/contracts/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const row = await db.one(`SELECT * FROM contracts WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!row) throw notFound("Müqavilə tapılmadı");
      res.json({ contract: row });
    }),
  );

  router.patch(
    "/contracts/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(z.object({ status: z.enum(["draft", "pending", "signed"]) }), req.body);
      const row = await db.one(`SELECT id FROM contracts WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!row) throw notFound("Müqavilə tapılmadı");
      await db.query(`UPDATE contracts SET status = $1 WHERE id = $2`, [body.status, req.params.id]);
      res.json({ ok: true });
    }),
  );

  router.get(
    "/contracts/:id/pdf",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const row = await db.one<{ title: string; number: string; body_md: string; created_at: string }>(
        `SELECT title, number, body_md, created_at FROM contracts WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!row) throw notFound("Müqavilə tapılmadı");
      const pdf = new PdfBuilder();
      pdf.text(row.title, 15, "#111A36");
      pdf.text(`${row.number} · ${formatAzDate(row.created_at.slice(0, 10))}`, 9, "#6B7385");
      pdf.doc.moveDown(1);
      for (const block of row.body_md.split("\n")) {
        const line = block.trim();
        if (!line) {
          pdf.doc.moveDown(0.4);
          continue;
        }
        if (line.startsWith("# ")) pdf.text(line.slice(2), 14, "#111A36");
        else if (line.startsWith("## ")) pdf.text(line.slice(3), 11, "#111A36");
        else pdf.text(line.replace(/\*\*/g, ""), 9.5, "#141B34");
      }
      const buffer = await pdf.toBuffer();
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-disposition", `attachment; filename="${row.number}.pdf"`);
      res.send(buffer);
    }),
  );

  router.get(
    "/contracts/:id/docx",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const row = await db.one<{ title: string; number: string; body_md: string }>(
        `SELECT title, number, body_md FROM contracts WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!row) throw notFound("Müqavilə tapılmadı");
      const paragraphs: Paragraph[] = [new Paragraph({ text: row.title, heading: HeadingLevel.HEADING_1 })];
      for (const block of row.body_md.split("\n")) {
        const line = block.replace(/\*\*/g, "").trimEnd();
        if (!line) {
          paragraphs.push(new Paragraph({ text: "" }));
          continue;
        }
        if (line.startsWith("## ")) {
          paragraphs.push(new Paragraph({ text: line.slice(3), heading: HeadingLevel.HEADING_2 }));
        } else if (line.startsWith("# ")) {
          paragraphs.push(new Paragraph({ text: line.slice(2), heading: HeadingLevel.HEADING_1 }));
        } else {
          paragraphs.push(new Paragraph({ children: [new TextRun({ text: line, size: 22 })] }));
        }
      }
      const doc = new Document({ sections: [{ properties: {}, children: paragraphs }] });
      const buffer = await Packer.toBuffer(doc);
      res.setHeader("content-type", "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      res.setHeader("content-disposition", `attachment; filename="${row.number}.docx"`);
      res.send(buffer);
    }),
  );

  // ---------------- Invoices / e-qaimə ----------------
  router.get(
    "/invoices",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { limit, offset } = pageParams(req);
      const rows = await db.query(
        `SELECT id, kind, series, number, issued_at, counterparty_name, counterparty_voen, net_total,
                vat_total, gross_total, status
           FROM invoices WHERE org_id = $1 ORDER BY created_at DESC LIMIT ${limit} OFFSET ${offset}`,
        [auth.orgId],
      );
      const total = await db.one<{ count: number }>(`SELECT COUNT(*) AS count FROM invoices WHERE org_id = $1`, [
        auth.orgId,
      ]);
      const totals = await db.one<{ gross: number | null; vat: number | null }>(
        `SELECT SUM(gross_total) AS gross, SUM(vat_total) AS vat FROM invoices WHERE org_id = $1`,
        [auth.orgId],
      );
      res.json({
        invoices: rows,
        total: Number(total?.count ?? 0),
        totals: { gross: Number(totals?.gross ?? 0), vat: Number(totals?.vat ?? 0) },
        kinds: INVOICE_KINDS,
      });
    }),
  );

  router.post(
    "/invoices",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({
          kind: z.enum(["default", "advance", "credit"]).default("default"),
          counterpartyId: z.string().optional(),
          buyerName: z.string().max(200).default(""),
          buyerVoen: z.string().max(20).default(""),
          issuedAt: z.string().refine(isValidIso, "Tarix düzgün deyil").optional(),
          operationDate: z.string().refine(isValidIso, "Tarix düzgün deyil").optional(),
          note: z.string().max(500).default(""),
          basis: z.string().max(200).default(""),
          originalInvoiceRef: z.string().max(120).optional(),
          lines: z
            .array(
              z.object({
                description: z.string().min(1).max(300),
                code: z.string().max(40).default(""),
                unit: z.string().max(30).default("ədəd"),
                qty: z.number().min(0.001),
                unitPrice: z.number().min(0),
                vatRate: z.number().min(0).max(100).default(18),
              }),
            )
            .min(1),
        }),
        req.body,
      );
      const profile = await getProfile(db, auth.orgId);
      if (!profile) throw notFound("Biznes profili tapılmadı");
      if (!profile.voen) throw badRequest("Satıcı VÖEN-i profilə daxil edilməlidir");

      const counterparty = body.counterpartyId
        ? await db.one<{ name: string; voen: string }>(
            `SELECT name, voen FROM counterparties WHERE id = $1 AND org_id = $2`,
            [body.counterpartyId, auth.orgId],
          )
        : null;
      const buyerName = counterparty?.name ?? body.buyerName;
      const buyerVoen = counterparty?.voen ?? body.buyerVoen;
      if (!buyerName) throw badRequest("Alıcının adı göstərilməlidir");

      const invoiceId = randomUUID();
      const series = "BVA";
      const number = await nextInvoiceNumber(db, auth.orgId, series);

      const prepared = body.lines.map((line, index) => {
        const net = toQepik(line.qty * line.unitPrice);
        const vat = percent(net, line.vatRate);
        return {
          ordinal: index + 1,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: line.qty,
          unitPrice: toQepik(line.unitPrice),
          net,
          vatRate: line.vatRate,
          vat,
          gross: net + vat,
        };
      });
      const netTotal = prepared.reduce((sum, line) => sum + line.net, 0);
      const vatTotal = prepared.reduce((sum, line) => sum + line.vat, 0);

      const issuedAt = body.issuedAt ?? todayIso();
      await db.query(
        `INSERT INTO invoices (id, org_id, kind, series, number, issued_at, operation_date, counterparty_id,
            counterparty_name, counterparty_voen, currency, note, net_total, vat_total, gross_total, status, created_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'AZN',$11,$12,$13,$14,'draft',$15,$16)`,
        [
          invoiceId,
          auth.orgId,
          body.kind,
          series,
          number,
          issuedAt,
          body.operationDate ?? issuedAt,
          body.counterpartyId ?? null,
          buyerName,
          buyerVoen,
          body.note,
          netTotal,
          vatTotal,
          netTotal + vatTotal,
          auth.userId,
          nowIso(),
        ],
      );

      for (const line of prepared) {
        await db.query(
          `INSERT INTO invoice_lines (id, invoice_id, ordinal, description, code, unit, qty, unit_price, net, vat_rate, vat_amount, gross)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [
            randomUUID(),
            invoiceId,
            line.ordinal,
            line.description,
            line.code,
            line.unit,
            line.qty,
            line.unitPrice,
            line.net,
            line.vatRate,
            line.vat,
            line.gross,
          ],
        );
      }
      await audit(db, req, "invoice.create", "invoice", invoiceId, { number, gross: netTotal + vatTotal });
      res.status(201).json({ id: invoiceId, number, netTotal, vatTotal, grossTotal: netTotal + vatTotal });
    }),
  );

  router.get(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const invoice = await db.one(`SELECT * FROM invoices WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!invoice) throw notFound("Qaimə tapılmadı");
      const lines = await db.query(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY ordinal`, [
        req.params.id,
      ]);
      res.json({ invoice, lines, schemaNote: SCHEMA_NOTE });
    }),
  );

  router.patch(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const body = parse(
        z.object({ status: z.enum(["draft", "issued", "confirmed", "cancelled"]) }),
        req.body,
      );
      const invoice = await db.one<{ id: string }>(`SELECT id FROM invoices WHERE id = $1 AND org_id = $2`, [
        req.params.id,
        auth.orgId,
      ]);
      if (!invoice) throw notFound("Qaimə tapılmadı");
      await db.query(`UPDATE invoices SET status = $1 WHERE id = $2`, [body.status, invoice.id]);
      res.json({ ok: true });
    }),
  );

  router.delete(
    "/invoices/:id",
    handler(async (req, res) => {
      const auth = requireRole(req, "accountant");
      const invoice = await db.one<{ status: string }>(
        `SELECT status FROM invoices WHERE id = $1 AND org_id = $2`,
        [req.params.id, auth.orgId],
      );
      if (!invoice) throw notFound("Qaimə tapılmadı");
      if (invoice.status === "issued" || invoice.status === "confirmed") {
        throw badRequest("Verilmiş qaimə silinmir; ləğv əməliyyatından istifadə edin");
      }
      await db.query(`DELETE FROM invoices WHERE id = $1`, [req.params.id]);
      res.json({ ok: true });
    }),
  );

  async function loadInvoice(orgId: string, id: string) {
    const invoice = await db.one<{
      id: string;
      kind: string;
      series: string;
      number: string;
      issued_at: string;
      operation_date: string;
      counterparty_name: string;
      counterparty_voen: string;
      currency: string;
      note: string;
      net_total: number;
      vat_total: number;
      gross_total: number;
    }>(`SELECT * FROM invoices WHERE id = $1 AND org_id = $2`, [id, orgId]);
    if (!invoice) throw notFound("Qaimə tapılmadı");
    const lines = await db.query<{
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
    }>(`SELECT * FROM invoice_lines WHERE invoice_id = $1 ORDER BY ordinal`, [id]);
    const profile = await getProfile(db, orgId);
    if (!profile) throw notFound("Biznes profili tapılmadı");
    return { invoice, lines, profile };
  }

  router.get(
    "/invoices/:id/xml",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { invoice, lines, profile } = await loadInvoice(auth.orgId, String(req.params.id));
      const input: InvoiceXmlInput = {
        kind: invoice.kind,
        series: invoice.series,
        number: invoice.number,
        issuedAt: invoice.issued_at,
        operationDate: invoice.operation_date,
        currency: invoice.currency,
        note: invoice.note,
        seller: { name: profile.legal_name, voen: profile.voen, address: profile.address },
        buyer: { name: invoice.counterparty_name, voen: invoice.counterparty_voen, address: "" },
        lines: lines.map((line) => ({
          ordinal: line.ordinal,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: Number(line.qty),
          unitPrice: Number(line.unit_price),
          net: Number(line.net),
          vatRate: Number(line.vat_rate),
          vatAmount: Number(line.vat_amount),
          gross: Number(line.gross),
        })),
        netTotal: Number(invoice.net_total),
        vatTotal: Number(invoice.vat_total),
        grossTotal: Number(invoice.gross_total),
        director: profile.legal_name,
      };

      // Never export figures that disagree with the stored rows.
      const mismatches = reconcileInvoice(input);
      if (mismatches.length) {
        throw conflict("Qaimənin məbləğləri uyğunlaşmır — XML ixracı dayandırıldı", { mismatches });
      }

      const xml = buildInvoiceXml(input);
      const filename = invoiceXmlFilename(invoice);
      await db.query(`UPDATE invoices SET xml = $1 WHERE id = $2`, [xml, invoice.id]);
      await audit(db, req, "invoice.xml", "invoice", invoice.id, { filename });
      res.setHeader("content-type", "application/xml; charset=utf-8");
      res.setHeader("content-disposition", `attachment; filename="${filename}"`);
      res.send(xml);
    }),
  );

  router.get(
    "/invoices/:id/pdf",
    handler(async (req, res) => {
      const auth = requireOrg(req);
      const { invoice, lines, profile } = await loadInvoice(auth.orgId, String(req.params.id));
      const buffer = await renderInvoicePdf({
        seller: { name: profile.legal_name, voen: profile.voen, address: profile.address },
        buyer: { name: invoice.counterparty_name, voen: invoice.counterparty_voen, address: "" },
        invoice: {
          kind: invoice.kind,
          series: invoice.series,
          number: invoice.number,
          issued_at: invoice.issued_at,
          operation_date: invoice.operation_date,
          note: invoice.note,
          net_total: Number(invoice.net_total),
          vat_total: Number(invoice.vat_total),
          gross_total: Number(invoice.gross_total),
        },
        lines: lines.map((line) => ({
          ordinal: line.ordinal,
          description: line.description,
          code: line.code,
          unit: line.unit,
          qty: Number(line.qty),
          unit_price: Number(line.unit_price),
          net: Number(line.net),
          vat_rate: Number(line.vat_rate),
          vat_amount: Number(line.vat_amount),
          gross: Number(line.gross),
        })),
      });
      res.setHeader("content-type", "application/pdf");
      res.setHeader("content-disposition", `attachment; filename="qaime-${invoice.series}-${invoice.number}.pdf"`);
      res.send(buffer);
    }),
  );

  return router;
}

export async function seedContractTemplates(db: Db): Promise<void> {
  for (const template of DEFAULT_TEMPLATES) {
    const existing = await db.one(`SELECT id FROM contract_templates WHERE code = $1`, [template.code]);
    if (existing) continue;
    await db.query(
      `INSERT INTO contract_templates (id, code, name, body_md, variables, status, version, legal_ref, updated_at)
       VALUES ($1,$2,$3,$4,$5,'approved',1,$6,$7)`,
      [
        randomUUID(),
        template.code,
        template.name,
        template.body,
        JSON.stringify(CONTRACT_VARIABLES),
        template.legalRef,
        nowIso(),
      ],
    );
  }
}
