// Quick calculator rules. Pure functions, no screen and no storage.
// Exact BigInt fractions, so 0.1 + 0.2 = 0.3 and 10 ÷ 3 × 3 = 10.

const RESULT_DECIMALS = 10;
export const MAX_OPERATIONS = 200;
export const MAX_AGE_MS = 48 * 60 * 60 * 1000;

const fraction = (s) => {
  const [int, frac = ''] = s.split('.');
  return [BigInt(int + frac), 10n ** BigInt(frac.length)];
};

/** ['50', '+', '5', '×', '3'] -> '65' (× and ÷ first, as on a phone calculator); null when dividing by zero. */
export function evaluate(tokens) {
  const terms = [fraction(tokens[0])];
  for (let i = 1; i < tokens.length; i += 2) {
    const [n, d] = fraction(tokens[i + 1]);
    if (tokens[i] === '+') terms.push([n, d]);
    else if (tokens[i] === '−') terms.push([-n, d]);
    else {
      if (tokens[i] === '÷' && n === 0n) return null;
      const [a, b] = terms.pop();
      terms.push(tokens[i] === '×' ? [a * n, b * d] : [a * d, b * n]);
    }
  }
  let [n, d] = terms.reduce(([a, b], [c, e]) => [a * e + c * b, b * e]);
  if (d < 0n) [n, d] = [-n, -d];
  const abs = n < 0n ? -n : n;
  const digits = ((abs * 10n ** BigInt(RESULT_DECIMALS) * 2n + d) / (d * 2n)).toString().padStart(RESULT_DECIMALS + 1, '0');
  const value = `${digits.slice(0, -RESULT_DECIMALS)}.${digits.slice(-RESULT_DECIMALS)}`.replace(/\.?0+$/, '');
  return n < 0n && value !== '0' ? `-${value}` : value;
}

/** '-1250.5' -> '−1,250.5' */
export function formatNumber(s) {
  const [int, ...frac] = s.replace('-', '−').split('.');
  return [int.replace(/\B(?=(\d{3})+$)/g, ','), ...frac].join('.');
}

export const formatTokens = (tokens) => tokens.map((t, i) => (i % 2 ? t : formatNumber(t))).join('');

/** Device-local "02/01/2027 10:35" */
export function formatTime(ms) {
  const d = new Date(ms), p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Operations to delete (input is oldest first): older than 48 hours, or outside the latest 200. */
export const outdated = (operations, now) =>
  operations.filter((op, i) => now - op.at > MAX_AGE_MS || i < operations.length - MAX_OPERATIONS);

/* ---------- The expression being typed: plain text such as "50+5×3" and a cursor position ---------- */

const MAX_DIGITS = 15;
const isOperator = (c) => !!c && '+−×÷'.includes(c);
const COMPLETE = /^−?(\d+\.?\d*|\.\d+)([+−×÷](\d+\.?\d*|\.\d+))*$/;
const tidy = (n) => n.replace(/^0+(?=\d)/, '').replace(/^\./, '0.').replace(/\.$/, '');

/** "−05+5." -> ['-5', '+', '5']; null while the expression is not complete. */
export function parse(text) {
  if (!COMPLETE.test(text)) return null;
  const negative = text[0] === '−';
  const tokens = text.slice(negative ? 1 : 0).match(/[+−×÷]|[\d.]+/g).map((t) => (isOperator(t) ? t : tidy(t)));
  if (negative) tokens[0] = `-${tokens[0]}`;
  return tokens;
}

/** Apply one key (digit, '.', operator or '⌫') at the cursor. */
export function edit({ text, at }, key) {
  const put = (from, to, s) => ({ text: text.slice(0, from) + s + text.slice(to), at: from + s.length });
  if (key === '⌫') {
    const next = at ? put(at - 1, at, '') : { text, at };
    return next.text === '−' ? { text: '', at: 0 } : next;
  }
  if (isOperator(key)) {
    if (!at || (at === 1 && text[0] === '−')) return { text, at };
    if (isOperator(text[at - 1])) return put(at - 1, at, key);
    return put(at, isOperator(text[at]) ? at + 1 : at, key);
  }
  const before = text.slice(0, at).match(/[\d.]*$/)[0];
  const number = before + text.slice(at).match(/^[\d.]*/)[0];
  if (key === '.') return number.includes('.') ? { text, at } : put(at, at, before ? '.' : '0.');
  if (before === '0') return put(at - 1, at, key);
  return number.replace('.', '').length >= MAX_DIGITS ? { text, at } : put(at, at, key);
}

/** One string per character, with the thousands comma attached: "1000+5" -> ['1', ',0', '0', '0', '+', '5'] */
export function withCommas(text) {
  const out = [...text];
  for (const m of text.matchAll(/(?<![\d.])\d+/g))
    for (let i = m[0].length - 3; i > 0; i -= 3) out[m.index + i] = `,${out[m.index + i]}`;
  return out;
}
