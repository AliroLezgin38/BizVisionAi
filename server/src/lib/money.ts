/** Money is stored and computed as integer qəpik (1 AZN = 100 qəpik). */

export function roundHalfUp(value: number): number {
  return Math.round(value + Number.EPSILON);
}

/** Parse user input ("1 250,50", "1250.5", 1250.5) into qəpik. */
export function toQepik(input: string | number | null | undefined): number {
  if (input === null || input === undefined || input === "") return 0;
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return 0;
    return roundHalfUp(input * 100);
  }
  const cleaned = input
    .replace(/\s/g, "")
    .replace(/₼/g, "")
    .replace(/(\d),(\d{1,2})$/, "$1.$2")
    .replace(/,/g, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return 0;
  return roundHalfUp(n * 100);
}

export function fromQepik(qepik: number): number {
  return Math.round(qepik) / 100;
}

/**
 * Stable display format: comma thousands, dot decimals ("48,250.00").
 * Deliberately not ICU-driven so server output never depends on the host locale.
 */
export function formatQepik(qepik: number, decimals = 2): string {
  const value = Math.abs(fromQepik(qepik));
  const fixed = value.toFixed(decimals);
  const [whole, fraction] = fixed.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const sign = qepik < 0 ? "-" : "";
  return decimals > 0 ? `${sign}${grouped}.${fraction}` : `${sign}${grouped}`;
}

export function azn(qepik: number): string {
  return `₼ ${formatQepik(qepik)}`;
}

/** Percentage of an amount in qəpik, rounded half-up. */
export function percent(amountQepik: number, rate: number): number {
  return roundHalfUp((amountQepik * rate) / 100);
}

/** Split a gross (VAT inclusive) amount into net + VAT. */
export function splitVat(grossQepik: number, rate: number): { net: number; vat: number } {
  if (rate <= 0) return { net: roundHalfUp(grossQepik), vat: 0 };
  const net = roundHalfUp((grossQepik * 100) / (100 + rate));
  return { net, vat: grossQepik - net };
}

export function num(value: unknown, fallback = 0): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return roundHalfUp((part * 10000) / total) / 100;
}
