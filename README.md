# BizVision AI

KOB-lar üçün maliyyə, satış və vergi platforması — Azərbaycan Respublikasının vergi qanunvericiliyinə uyğun hesablamalar, sənəd hazırlanması və AI köməkçisi.

Layihə iki hissədən ibarətdir:

| Qovluq | Nə | Texnologiya |
| --- | --- | --- |
| `/` | Veb tətbiq (UI) | Vite, React 19, TypeScript, Tailwind 3 |
| `/server` | REST API | Node 22+, Express 5, TypeScript, Zod |

## İşə salma

```bash
# 1) UI asılılıqları
npm install

# 2) API asılılıqları
cd server && npm install && cd ..

# 3) API (http://127.0.0.1:8787)
cd server && npx tsx src/index.ts

# 4) UI (http://127.0.0.1:5173) — ayrı terminalda
npm run dev
```

`npm run dev` Vite proxy-si ilə `/api` sorğularını `127.0.0.1:8787`-ə yönləndirir.

**Demo hesab:** `demo@bizvision.az` / `Demo1234` (Caspian Retail MMC, 6 aylıq satış məlumatı ilə).

## Konfiqurasiya

`server/.env` (`.env.example` əsasında yaradılır). Bütün açarlar opsionaldır — olmadıqda sistem işləyir, həmin funksiya "konfiqurasiya gözləyir" vəziyyətində göstərilir.

| Dəyişən | Təyinat |
| --- | --- |
| `DATABASE_URL` | Boş olduqda quraşdırılmış **PGlite** (`server/data/pglite`) istifadə olunur; dolu olduqda PostgreSQL (`pg`) |
| `AUTH_SECRET` | Sessiya heşləri üçün sirr (istehsalda mütləq dəyişin) |
| `MONGODB_URI`, `MONGODB_DB` | MongoDB Atlas (Opsional) — audit/hadisə jurnalı üçün sənəd anbarı |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_CHAT_MODEL`, `AI_EMBED_MODEL` | İstənilən OpenAI-uyğun model (chat + embedding) |
| `TREND_PROVIDER`, `TREND_API_KEY` | `none` / `serpapi` / `dataforseo` |
| `SMTP_URL`, `MAIL_FROM` | E-poçt xatırlatmaları |
| `EPOINT_PUBLIC_KEY`, `EPOINT_PRIVATE_KEY` | Abunəlik ödənişi (Epoint) |
| `VOEN_AUTOCHECK` | e-taxes yoxlaması (default `false`, hüquqi baxış tələb edir) |
| `PDF_FONT_PATH` | AZ hərfləri olan TTF (default: sistem fontları avtomatik yoxlanılır) |

## Funksiyalar

- **Auth və multi-tenant:** scrypt + opaque sessiya cookie, təşkilat (org) və rollar — `owner`, `accountant`, `viewer`, platforma `admin`.
- **Satış:** əl ilə qeyd, CSV/XLSX idxal (sütun uyğunlaşdırma, səhifə-səhifə xəta hesabatı), xərclər.
- **Analitika:** dövr xülasəsi, aylıq dinamika, məhsul üzrə marja, vergi rejimi müqayisəsi.
- **Vergi:** 2026 dərəcələri ilə deterministik mühərrik (ƏDV 18%, sadələşdirilmiş 2/8/6%, mənfəət 20%, əməkhaqqı 3/10/14%, sosial və işsizlik), son tarixlər bayram nəzərə alınmaqla növbəti iş gününə keçir, vergi ehtiyatı planı, xatırlatmalar.
- **Müqavilələr:** təsdiqlənmiş şablonlar, dəyişənlərin doldurulması, PDF və DOCX ixracı.
- **Qaimələr (e-qaimə):** adi/avans/kredit, seriya-nömrə, 18% ƏDV, kanonik **XML** (VM m. 71-1) və AZ hərfli **PDF**. XML imzalanmamış hazırlanır — e-imza ilə imzalanıb e-qaimə portalına yüklənir.
- **Kontragentlər:** VÖEN format yoxlaması, əl ilə status qeydi, e-taxes keçidi.
- **AI:** provayder-neytral klient, RAG (bilik bazası + mənbə sitatları), trend siqnalları, stok/qiymət/tədarükçü tövsiyələri. Bütün rəqəmlər kodda hesablanır — model yalnız izah yazır.
- **Hesabat:** aylıq hesabat JSON və PDF.
- **Kommersiya:** planlar, Epoint checkout + callback, ödəniş tarixçəsi, əl ilə (yalnız dev) aktivləşdirmə.
- **İnteqrasiya:** API açarları (Bearer), webhook-lar (HMAC imza), 1C/ERP REST kontraktı.
- **Uyğunluq:** audit jurnalı, məlumat ixracı (JSON), hesabın silinməsi, razılıq qeydi (998-IIIQ).
- **Demo məlumatlar:** bütün ekranlar verilənlər bazasından oxuyur — demo təşkilat üçün 24 məhsul, ~960 satış (8 ay), 48 xərc, 18 qaimə, 6 müqavilə, 10 kontragent, 6 bildiriş, trend siqnalları və tövsiyələr yaradılır. Yenidən yaratmaq üçün: `cd server && npx tsx src/scripts/reseed-demo.ts`.
- **MongoDB:** audit hadisələri əlavə olaraq Atlas-dakı `audit_events` kolleksiyasına yazılır; status «İnteqrasiyalar» səhifəsində görünür. Qaimə, vergi və satış kimi tranzaksiya məlumatları relyasiya bazasında qalır (pul/sənəd bütövlüyü üçün).

## Testlər

```bash
cd server
npm test          # vergi mühərriki, əməkhaqqı, qaimə XML, məbləğ sözlə, tarixlər
npm run typecheck
```

```bash
npm run build     # UI: tsc -b && vite build
```

## Məhdudiyyətlər

- **e-qaimənin portala avtomatik göndərilməsi yoxdur** — rəsmi maşın-maşın API və e-imza sertifikatı tələb olunur. Sistem XML faylını hazırlayır; göndəriş istifadəçi tərəfindən aparılır.
- **Vergi bəyannaməsinin dövlət portalına təqdimi** əhatəyə daxil deyil.
- Hüquqi mətnlər (şablonlar, qaydalar) **ekspert təsdiqi** tələb edir; admin panelindən təsdiqlənir.
- Fərdi məlumatlar sisteminin dövlət qeydiyyatı inzibati addımdır.
- Bazar trend provayderi yalnız rəsmi API ilə işləyir; scraping edilmir.
