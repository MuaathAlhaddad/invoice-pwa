// The ONLY place where invoice arithmetic happens.
// Everything is exact integer (BigInt) maths: no floating point, no parser-provided totals.
import { toAsciiDigits } from './arabic.js';

export const QTY_DECIMALS = 3;
export const PRICE_DECIMALS = 2; // halalas

/** Clean what a person typed ("٧٫٥", "7,5", "1,250") into "7.5" / "1250", or null if not a valid positive decimal. */
export function normalizeDecimal(input, maxDecimals) {
  let s = toAsciiDigits(String(input ?? '')).trim().replace(/٫/g, '.').replace(/٬/g, ',');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  let [int, frac = ''] = s.split('.');
  int = int.replace(/^0+(?=\d)/, '') || '0';
  frac = frac.replace(/0+$/, '');
  if (frac.length > maxDecimals || int.length > 9) return null;
  return frac ? `${int}.${frac}` : int;
}

function toScaled(input, decimals) {
  const s = normalizeDecimal(input, decimals);
  if (s === null) return null;
  const [int, frac = ''] = s.split('.');
  return BigInt(int + frac.padEnd(decimals, '0'));
}

/** "70" -> 7000n halalas; null when invalid. */
export const priceToHalalas = (p) => toScaled(p, PRICE_DECIMALS);
export const qtyToThousandths = (q) => toScaled(q, QTY_DECIMALS);

/** quantity × unit price in halalas, rounded half-up to the nearest halala; null when either is missing/invalid. */
export function lineTotal(qty, price) {
  const q = qtyToThousandths(qty);
  const p = priceToHalalas(price);
  if (q === null || p === null || q === 0n) return null;
  return (q * p + 500n) / 1000n;
}

/** Sum of the very same rounded line totals that are displayed, so it always adds up. */
export function grandTotal(items) {
  return items.reduce((sum, it) => sum + (lineTotal(it.qty, it.price) ?? 0n), 0n);
}

/** 3500n -> "35", 1250n -> "12.50", 125000000n -> "1,250,000" */
export function formatMoney(halalas) {
  const int = (halalas / 100n).toString().replace(/\B(?=(\d{3})+$)/g, ',');
  const frac = halalas % 100n;
  return frac ? `${int}.${frac.toString().padStart(2, '0')}` : int;
}
