import type { Db } from "../../db/client.js";
import { isTrendConfigured } from "../../env.js";
import { notify } from "../../lib/auth.js";
import { addDays, daysBetween, formatAzDate, nowIso, todayIso } from "../../lib/dates.js";
import { sendMail } from "../../lib/mailer.js";
import { azn } from "../../lib/money.js";
import { refreshObligations, taxMonthsAround, type ObligationRow, type Profile } from "../../lib/store.js";
import { fireWebhooks, inBatches } from "../../lib/util.js";
import { collectSignals, generateRecommendations } from "../ai/insights.js";
import { reindexChunksIfNeeded } from "../ai/rag.js";

/** Days before a tax deadline on which the company is reminded. */
const REMIND_AT = [7, 1, 0];

async function remindCompany(db: Db, profile: Profile): Promise<number> {
  const today = todayIso();
  const obligations = (await refreshObligations(db, profile.org_id, profile, taxMonthsAround(today.slice(0, 7)))) as (ObligationRow & {
    reminded_at?: number[];
  })[];
  let sent = 0;
  for (const row of obligations) {
    const days = daysBetween(today, row.due_date);
    if (row.status === "paid" || row.amount_due <= 0 || !REMIND_AT.includes(days)) continue;
    // Claiming the slot first keeps overlapping runs from reminding twice.
    const claimed = await db
      .collection("tax_obligations")
      .updateOne({ id: row.id, reminded_at: { $ne: days } }, { $addToSet: { reminded_at: days } });
    if (!claimed) continue;

    const title = days === 0 ? "Bu gün vergi ödənişi var" : `${days} gün sonra vergi ödənişi`;
    const body = `${row.title} — ${formatAzDate(row.due_date)}, məbləğ ${azn(row.amount_due)}.`;
    await notify(db, profile.org_id, title, body, "reminder");
    if (profile.email && profile.email_reminders !== false) {
      const delivered = await sendMail(profile.email, `BizVision AI — ${title}`, [profile.legal_name, body]);
      await db.collection("mail_log").insertOne({ org_id: profile.org_id, kind: "reminder", delivered, created_at: nowIso() });
    }
    await fireWebhooks(db, profile.org_id, "obligation.due", { id: row.id, title: row.title, dueDate: row.due_date, amount: row.amount_due, days });
    sent += 1;
  }
  return sent;
}

export async function sendDueReminders(db: Db): Promise<number> {
  const profiles = await db.collection<Profile>("business_profiles").find({});
  let sent = 0;
  await inBatches(profiles, 5, async (profile) => {
    try {
      sent += await remindCompany(db, profile);
    } catch (error) {
      console.error(`[jobs] xatırlatma (${profile.org_id}):`, error);
    }
  });
  return sent;
}

/** Weekly market and stock signals for companies that sold something recently. */
export async function refreshInsights(db: Db): Promise<number> {
  const orgs = await db
    .collection("sales")
    .aggregate<{ _id: string }>([{ $match: { occurred_on: { $gte: addDays(todayIso(), -30) } } }, { $group: { _id: "$org_id" } }]);
  await inBatches(orgs, 3, async ({ _id: orgId }) => {
    try {
      const signals = await collectSignals(db, orgId);
      await generateRecommendations(db, orgId);
      if (isTrendConfigured && !signals.some((row) => row.source === "google_trends")) {
        console.warn(`[jobs] bazar trendi alınmadı (${orgId})`);
      }
    } catch (error) {
      console.error(`[jobs] tövsiyə (${orgId}):`, error);
    }
  });
  return orgs.length;
}

async function cleanUp(db: Db): Promise<void> {
  const now = nowIso();
  await Promise.all([
    db.collection("sessions").deleteMany({ expires_at: { $lt: now } }),
    db.collection("password_resets").deleteMany({ expires_at: { $lt: now } }),
    // An expired paid period must not stay "active" forever.
    db
      .collection("subscriptions")
      .updateMany({ status: { $in: ["active", "trialing"] }, current_period_end: { $lt: now } }, { $set: { status: "expired", updated_at: now } }),
  ]);
}

/** Everything that runs once a day (Vercel Cron, or the timer in `index.ts`). */
export async function runDailyJobs(db: Db): Promise<{ reminders: number; insights: number }> {
  await cleanUp(db);
  const reminders = await sendDueReminders(db);
  const monday = new Date(`${todayIso()}T00:00:00Z`).getUTCDay() === 1;
  const insights = monday ? await refreshInsights(db) : 0;
  await reindexChunksIfNeeded(db).catch((error) => console.warn("[jobs] reindeks:", error));
  return { reminders, insights };
}
