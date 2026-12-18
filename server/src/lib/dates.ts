/**
 * Date helpers. Every date in the database is an ISO `YYYY-MM-DD` string and
 * every timestamp an ISO-8601 string, so no driver-specific parsing leaks in.
 */

export const MONTHS_AZ = [
  "Yanvar",
  "Fevral",
  "Mart",
  "Aprel",
  "May",
  "İyun",
  "İyul",
  "Avqust",
  "Sentyabr",
  "Oktyabr",
  "Noyabr",
  "Dekabr",
];

export const WEEKDAYS_AZ = ["B.e.", "Ç.a.", "Çər.", "C.a.", "Cüm.", "Şən.", "Baz."];

export function toIso(date: Date): string {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, "0");
  const d = `${date.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Azerbaijan is UTC+4 all year round (no daylight saving). */
const BAKU_OFFSET_MS = 4 * 60 * 60 * 1000;

/** Today's date in Baku, whatever timezone the host runs in (Vercel uses UTC). */
export function todayIso(): string {
  return new Date(Date.now() + BAKU_OFFSET_MS).toISOString().slice(0, 10);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function parseIso(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

export function isValidIso(iso: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return false;
  const date = parseIso(iso);
  return !Number.isNaN(date.getTime()) && toIso(date) === iso;
}

export function addDays(iso: string, days: number): string {
  const date = parseIso(iso);
  date.setDate(date.getDate() + days);
  return toIso(date);
}

export function addMonths(iso: string, months: number): string {
  const date = parseIso(iso);
  const day = date.getDate();
  date.setDate(1);
  date.setMonth(date.getMonth() + months);
  const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  date.setDate(Math.min(day, lastDay));
  return toIso(date);
}

export function lastDayOfMonth(year: number, month1: number): number {
  return new Date(year, month1, 0).getDate();
}

export function monthStart(iso: string): string {
  const d = parseIso(iso);
  return toIso(new Date(d.getFullYear(), d.getMonth(), 1));
}

export function monthEnd(iso: string): string {
  const d = parseIso(iso);
  return toIso(new Date(d.getFullYear(), d.getMonth() + 1, 0));
}

export function yearOf(iso: string): number {
  return parseIso(iso).getFullYear();
}

export function monthOf(iso: string): number {
  return parseIso(iso).getMonth() + 1;
}

export function quarterOf(iso: string): number {
  return Math.floor((monthOf(iso) - 1) / 3) + 1;
}

export function quarterRange(year: number, quarter: number): { start: string; end: string } {
  const startMonth = (quarter - 1) * 3 + 1;
  const start = `${year}-${`${startMonth}`.padStart(2, "0")}-01`;
  const endMonth = startMonth + 2;
  const end = `${year}-${`${endMonth}`.padStart(2, "0")}-${lastDayOfMonth(year, endMonth)}`;
  return { start, end };
}

export function monthRange(year: number, month: number): { start: string; end: string } {
  return {
    start: `${year}-${`${month}`.padStart(2, "0")}-01`,
    end: `${year}-${`${month}`.padStart(2, "0")}-${lastDayOfMonth(year, month)}`,
  };
}

export function formatAzDate(iso: string): string {
  if (!iso) return "";
  const d = parseIso(iso.slice(0, 10));
  return `${d.getDate()} ${MONTHS_AZ[d.getMonth()]} ${d.getFullYear()}`;
}

export function formatAzMonth(iso: string): string {
  const d = parseIso(iso);
  return `${MONTHS_AZ[d.getMonth()]} ${d.getFullYear()}`;
}

/** Public holidays of the Republic of Azerbaijan. Moveable religious dates must be confirmed yearly. */
const HOLIDAYS: Record<string, string[]> = {
  "2025": [
    "01-01", "01-02", "01-20", "03-08", "03-20", "03-21", "03-24", "03-30", "03-31",
    "05-09", "05-28", "06-05", "06-06", "06-15", "06-26", "11-08", "11-09", "11-12", "11-17", "12-31",
  ],
  "2026": [
    "01-01", "01-02", "01-20", "03-08", "03-20", "03-21", "03-23", "03-24", "03-20", "03-21",
    "05-09", "05-27", "05-28", "06-15", "06-26", "11-08", "11-09", "11-12", "11-17", "12-31",
  ],
  "2027": [
    "01-01", "01-02", "01-20", "03-08", "03-20", "03-21", "03-22", "03-23", "03-24",
    "05-09", "05-16", "05-17", "05-28", "06-15", "06-26", "11-08", "11-09", "11-12", "11-17", "12-31",
  ],
};

export function isHoliday(iso: string): boolean {
  const year = iso.slice(0, 4);
  const md = iso.slice(5);
  return (HOLIDAYS[year] ?? []).includes(md);
}

export function isBusinessDay(iso: string): boolean {
  const day = parseIso(iso).getDay();
  return day !== 0 && day !== 6 && !isHoliday(iso);
}

/** Deadlines that land on a weekend or holiday move to the next business day. */
export function nextBusinessDay(iso: string): string {
  let current = iso;
  let guard = 0;
  while (!isBusinessDay(current) && guard < 20) {
    current = addDays(current, 1);
    guard += 1;
  }
  return current;
}

export function daysBetween(fromIso: string, toIsoDate: string): number {
  const a = parseIso(fromIso).getTime();
  const b = parseIso(toIsoDate).getTime();
  return Math.round((b - a) / 86_400_000);
}
