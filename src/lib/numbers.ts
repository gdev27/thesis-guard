/** Canonical digits for derived figures. 8 decimal places kills binary noise. */
export function formatNum(n: number): string {
  if (!Number.isFinite(n)) {
    throw new Error("formatNum expected a finite number");
  }
  const rounded = Math.round(n * 1e8) / 1e8;
  return Object.is(rounded, -0) ? "0" : String(rounded);
}

const NUMBER_RE =
  /(?<![A-Za-z0-9.])[+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?%?(?![A-Za-z])/g;

export type NumericToken = { raw: string; value: number };

export function extractNumbers(text: string): NumericToken[] {
  const out: NumericToken[] = [];
  for (const match of text.matchAll(NUMBER_RE)) {
    const raw = match[0];
    const value = Number(raw.replace(/[$,]/g, "").replace(/%$/, ""));
    if (Number.isFinite(value)) out.push({ raw, value });
  }
  return out;
}

export function sameNumber(a: number, b: number): boolean {
  const tol = 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  return Math.abs(a - b) <= tol;
}

/** Integer base units without floating tail. */
export function toBaseUnits(amount: number, decimals: number): string {
  if (!(amount > 0) || !Number.isInteger(decimals) || decimals < 0 || decimals > 18) {
    throw new Error("Invalid base-unit amount");
  }
  const fixed = amount.toFixed(decimals);
  const [whole, frac = ""] = fixed.split(".");
  const digits = `${whole}${frac}`.replace(/^0+(?=\d)/, "");
  return digits === "" ? "0" : digits;
}
