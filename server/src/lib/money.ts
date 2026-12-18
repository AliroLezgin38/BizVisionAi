/** Money is stored and computed as integer qəpik (1 AZN = 100 qəpik). */

export function roundHalfUp(value: number): number {
  return Math.round(value + Number.EPSILON);
}

/**
 * Parses a number typed by a person or exported by a spreadsheet:
 * "1 250,50", "1.250,50", "1,250.50", "₼ 12", 12.5. Returns null when unreadable.
 */
export function parseNumber(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  let text = String(input ?? "").replace(/[\s\u00a0]|₼|azn|%/gi, "");
  if (!text) return null;
  const comma = text.lastIndexOf(",");
  const dot = text.lastIndexOf(".");
  if (comma >= 0 && dot >= 0) {
    // The separator that comes last is the decimal one.
    text = comma > dot ? text.replace(/\./g, "").replace(",", ".") : text.replace(/,/g, "");
  } else if (comma >= 0) {
    // "1,250" / "1,250,000" are thousands; "12,5" is a decimal.
    text = /^-?\d{1,3}(,\d{3})+$/.test(text) ? text.replace(/,/g, "") : text.replace(",", ".");
  }
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

/** Parse user input ("1 250,50", "1250.5", 1250.5) into qəpik. */
export function toQepik(input: string | number | null | undefined): number {
  return roundHalfUp((parseNumber(input) ?? 0) * 100);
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

export function pct(part: number, total: number): number {
  if (!total) return 0;
  return roundHalfUp((part * 10000) / total) / 100;
}
