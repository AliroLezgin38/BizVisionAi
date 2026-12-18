# BizVision AI

KOB-lar üçün maliyyə, satış və vergi platforması — Azərbaycan Respublikasının vergi qanunvericiliyinə uyğun hesablamalar, sənəd hazırlanması və AI köməkçisi.

Layihə iki hissədən ibarətdir:

| Qovluq | Nə | Texnologiya |
| --- | --- | --- |
| `/` | Veb tətbiq (UI) | Vite, React 19, TypeScript, Tailwind 3 |
| `/server` | REST API | Node 22+, Express 5, TypeScript, Zod |

## İşə salma

```bash
# 1) Asılılıqlar
npm ci
cd server && npm ci && cp .env.example .env && cd ..   # .env faylında MONGODB_URI yazın

# 2) API (http://127.0.0.1:8787)
npm run dev:api

# 3) UI (http://127.0.0.1:5173) — ayrı terminalda
npm run dev
```

`npm run dev` Vite proxy-si ilə `/api` sorğularını `127.0.0.1:8787`-ə yönləndirir.

**Demo hesab:** giriş səhifəsindəki «Demo hesabla bax» düyməsi (Caspian Retail MMC, 8 aylıq nümunə məlumat). Production-da yalnız `SEED_DEMO=true` olduqda yaranır.

## Konfiqurasiya

`server/.env` (`.env.example` əsasında yaradılır). Yalnız `MONGODB_URI` məcburidir; qalan açarlar olmadıqda sistem işləyir, həmin funksiya söndürülmüş olur.

| Dəyişən | Təyinat |
| --- | --- |
| `MONGODB_URI`, `MONGODB_DB` | MongoDB Atlas — bütün tətbiq məlumatları |
| `AUTH_SECRET` | Sessiya və API açarı heşləri üçün sirr. İstehsalda mütləq təyin edin; sonradan dəyişsəniz bütün sessiyalar və API açarları etibarsız olur |
| `PLATFORM_ADMIN_EMAILS` | Vergi qaydalarını və şablonları təsdiqləyən ekspertlərin e-poçtları (vergüllə). Bu olmadan production-da admin paneli bağlıdır |
| `CRON_SECRET` | Gündəlik işlər (xatırlatma, trend, təmizlik) üçün sirr |
| `SMTP_URL`, `MAIL_FROM` | Vergi xatırlatmaları və şifrə bərpası üçün e-poçt |
| `AI_BASE_URL`, `AI_API_KEY`, `AI_CHAT_MODEL` | İstənilən OpenAI-uyğun chat modeli |
| `AI_EMBED_BASE_URL`, `AI_EMBED_API_KEY`, `AI_EMBED_MODEL` | Embedding modeli (boşdursa chat provayderi) |
| `TREND_PROVIDER`, `TREND_API_KEY` | `serpapi` — Google Trends (Azərbaycan) |
| `EPOINT_PUBLIC_KEY`, `EPOINT_PRIVATE_KEY` | Kartla abunəlik ödənişi; Epoint kabinetində `result_url`: `/api/v1/billing/webhook` |
| `SEED_DEMO` | `true` — production-da da demo hesab yaradılsın |
| `PDF_FONT_PATH` | AZ hərfləri olan başqa TTF |

## Vercel-də deploy (tək layihə)

Frontend və API **eyni Vercel layihəsində** deploy olunur — iki ayrı layihə lazım deyil:

- `api/[...path].js` — bütün `/api/*` sorğularını qəbul edən tək serverless funksiya; Express tətbiqi `server/dist/serverless.js`-dən yüklənir.
- `dist` — Vite ilə yığılmış statik frontend (`outputDirectory`).
- `vercel.json` — `buildCommand: npm run build:all` (UI + API birlikdə), SPA fallback → `/index.html`.
- `{"source": "/api/:path*", "destination": "/api/[...path]"}` rewrite-ı **mütləqdir**: Vercel-də adi (Next.js olmayan) funksiya üçün `[...path]` fayl adı yalnız bir seqmenti tutur, ona görə bu rewrite olmadan `/api/v1/health` kimi nested yollar platformada `404 NOT_FOUND` qaytarır.
- `assets/fonts/DejaVuSans.ttf` — PDF ixracı üçün AZ hərfli şrift repoda saxlanılır (Vercel-də sistem şriftləri yoxdur) və `includeFiles` ilə funksiyaya əlavə olunur.

```bash
npm i -g vercel   # bir dəfə
vercel            # preview deploy
vercel --prod     # production deploy
```

Vercel → Project → Settings → Environment Variables bölməsində ən azı bunları təyin edin: `MONGODB_URI`, `MONGODB_DB`, `AUTH_SECRET`, `PLATFORM_ADMIN_EMAILS`, `CRON_SECRET`. Custom domen üçün `APP_ORIGIN` da lazımdır (şifrə bərpası və ödəniş keçidləri bu ünvana qurulur).

Hər gün 04:00 UTC-də Vercel Cron `/api/v1/cron/daily` ünvanını çağırır: vergi xatırlatmaları, bazar ertəsi trend siqnalları və tövsiyələr, vaxtı keçmiş sessiyaların təmizlənməsi.

### Sürət

- **Regionu uyğunlaşdırın — ən vacib addım.** Vercel funksiyaları standart olaraq ABŞ-da (`iad1`) işləyir. Atlas klasteri Avropadadırsa, hər baza sorğusu okeanı keçir. Atlas → Database → klasterin regionuna baxın və Vercel → Settings → Functions → Function Region bölməsində eyni şəhəri seçin (Frankfurt = `fra1`).
- Seed və indeks yaratma hər release-də bir dəfə işləyir (`system_meta`), sonrakı cold start-lar bir oxunuşla başlayır.
- `server/src/db/migrate.ts` bütün indeksləri saxlayır; yeni sorğu filtri əlavə edəndə indeksini də ora yazın.
- Dashboard bir sorğu ilə yüklənir; siyahılar bazada səhifələnir; analitika MongoDB aqreqasiyası ilə hesablanır.

### «MongoDB yüklənmədi» xətası (deploy-dan sonra)

Sayt açılanda `İstinad məlumatları (MongoDB) yüklənmədi` görünürsə, serverless funksiya bazaya qoşula bilmir və bütün `/api/*` sorğuları `503` qaytarır. Səbəbi tapmaq üçün brauzerde `https://<layihə>.vercel.app/api/v1/reference` açın — cavabdaki `detail` sahəsi dəqiq səbəbi göstərir. Ən çox rast gəlinən üç səbəb:

1. **`MONGODB_URI` Vercel-də yoxdur.** `server/.env` git-ə düşmür (`.gitignore`), ona görə açarı Vercel → Settings → Environment Variables bölməsində `Production` (və istəsəniz `Preview`) üçün əlavə edin, sonra **yenidən deploy** edin. Dəyəri dırnaq işarələri olmadan yapışdırın: `mongodb+srv://user:pass@cluster.mongodb.net`.
2. **Atlas IP siyahısı Vercel-i buraxmır.** Vercel funksiyalarının IP-si sabit deyil — Atlas → Network Access bölməsində `0.0.0.0/0` (və ya Vercel-in rəsmi inteqrasiyası) əlavə olunmalıdır. Yerli maşında işləyib Vercel-də işləməməsi adətən bundan olur.
3. **Yanlış mühit / köhnə deploy.** Açar yalnız `Development` üçün verilibsə production funksiyası onu görmür; env dəyişənləri deploy zamanı oxunur, ona görə hər dəyişiklikdən sonra redeploy lazımdır.

Yoxlama: `/api/v1/health` bazaya real sorğu göndərir və `{"ok":true,"db":"mongo"}` qaytarmalıdır.

## Funksiyalar

- **Şirkət hesabı:** qeydiyyat, şifrə bərpası və dəyişdirilməsi, bir istifadəçi üçün bir neçə şirkət (mühasiblər üçün), rollar — `owner`, `accountant`, `viewer`. Platforma admini ayrıca icazədir və şirkət rolundan asılı deyil.
- **Data yükləmə:** satış, məhsul, xərc və kontragentlərin Excel/CSV idxalı — nümunə fayl, sütun uyğunlaşdırma, xətalı sətirlərin siyahısı, eyni faylın təkrar yüklənməsinin qarşısının alınması, satış və xərc idxalının geri qaytarılması.
- **Anbar:** məhsul kataloqu, stok qalığı (satışda avtomatik azalır), maya dəyəri, məhsul statistikası.
- **Analitika:** dövr xülasəsi, aylıq dinamika, məhsul üzrə marja, vergi rejimi müqayisəsi, aylıq PDF hesabat.
- **Vergi:** 2026 dərəcələri ilə deterministik mühərrik (ƏDV 18%, sadələşdirilmiş 2/8%, mənfəət 20%, əməkhaqqı), iş gününə keçən son tarixlər, vergi ehtiyatı planı, 7/1/0 gün qalmış bildiriş və e-poçt. Dərəcə və tarixlər admin panelində versiyalanır və yalnız təsdiqdən sonra tətbiq olunur.
- **Müqavilələr:** təsdiqlənmiş şablonlar, PDF və Word ixracı.
- **Qaimələr:** adi/avans/kredit, təkrarlanmayan nömrə, kanonik **XML** (VM m. 71-1) və **PDF**. XML imzalanmamış hazırlanır — e-imza ilə imzalanıb e-qaimə portalına yüklənir.
- **AI köməkçi:** şirkətin öz rəqəmləri və bilik bazası (RAG) əsasında cavab, söhbət tarixçəsi, stok/qiymət tövsiyələri, daxili satış və Google Trends siqnalları. Bütün rəqəmlər kodda hesablanır — model yalnız izah yazır.
- **İnteqrasiya:** API açarları (yalnız biznes məlumatlarına giriş), HMAC imzalı webhook-lar, 1C/ERP üçün REST kontraktı, Epoint ödənişi.
- **Uyğunluq:** əməliyyat jurnalı, JSON ixrac, şirkətin bütün məlumatları ilə silinməsi, razılıq qeydi (998-IIIQ).
- **Pilot rəyi:** hər səhifədə «Rəy bildir» düyməsi, rəylər admin panelində.

Demo məlumatı yeniləmək: `cd server && npx tsx src/scripts/reseed-demo.ts` (yalnız demo şirkətə toxunur).

## Testlər

```bash
cd server
npm test                                                # hesablama və idxal testləri
TEST_MONGODB_URI=mongodb://127.0.0.1:27017 npm test     # üstəgəl API testləri (müvəqqəti baza yaradıb silir)
```

```bash
npm run lint && npm run build:all
```

GitHub Actions (`.github/workflows/ci.yml`) hər push və pull request üçün hamısını işlədir.

## Məhdudiyyətlər

- **e-qaimənin portala avtomatik göndərilməsi yoxdur** — rəsmi maşın-maşın API və e-imza sertifikatı tələb olunur. Sistem XML faylını hazırlayır; göndəriş istifadəçi tərəfindən aparılır.
- **Vergi bəyannaməsinin dövlət portalına təqdimi** əhatəyə daxil deyil.
- Hüquqi mətnlər (şablonlar, qaydalar) **ekspert təsdiqi** tələb edir; admin panelindən təsdiqlənir.
- Fərdi məlumatlar sisteminin dövlət qeydiyyatı inzibati addımdır.
- Bazar trend provayderi yalnız rəsmi API ilə işləyir; scraping edilmir.
