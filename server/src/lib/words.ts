const ONES = ["", "bir", "iki", "üç", "dörd", "beş", "altı", "yeddi", "səkkiz", "doqquz"];
const TENS = ["", "on", "iyirmi", "otuz", "qırx", "əlli", "altmış", "yetmiş", "səksən", "doxsan"];

function threeDigits(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds > 0) parts.push(hundreds === 1 ? "yüz" : `${ONES[hundreds]} yüz`);
  if (rest >= 10) {
    const ten = Math.floor(rest / 10);
    const one = rest % 10;
    parts.push(TENS[ten]);
    if (one > 0) parts.push(ONES[one]);
  } else if (rest > 0) {
    parts.push(ONES[rest]);
  }
  return parts.join(" ");
}

/** 1234 -> "min iki yüz otuz dörd" */
export function numberToWordsAz(value: number): string {
  if (value === 0) return "sıfır";
  const groups: { divisor: number; label: string }[] = [
    { divisor: 1_000_000_000, label: "milyard" },
    { divisor: 1_000_000, label: "milyon" },
    { divisor: 1_000, label: "min" },
    { divisor: 1, label: "" },
  ];
  let remaining = Math.floor(Math.abs(value));
  const parts: string[] = [];
  for (const { divisor, label } of groups) {
    const count = Math.floor(remaining / divisor);
    if (count > 0) {
      remaining -= count * divisor;
      if (label === "min" && count === 1) parts.push("min");
      else parts.push(`${threeDigits(count)}${label ? ` ${label}` : ""}`.trim());
    }
  }
  return parts.join(" ");
}

/** Qəpik amount to Azerbaijani words, as required on e-qaimə totals. */
export function amountInWords(amountQepik: number): string {
  const manat = Math.floor(amountQepik / 100);
  const qepikPart = Math.abs(amountQepik % 100);
  const manatText = `${numberToWordsAz(manat)} manat`;
  if (!qepikPart) return `${manatText} 00 qəpik`;
  return `${manatText} ${String(qepikPart).padStart(2, "0")} qəpik`;
}
