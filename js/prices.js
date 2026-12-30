// Price memory rules. Pure functions over PriceRecord[] (see store.js).
import { normalize } from './arabic.js';
import { priceToHalalas } from './money.js';

/** Identity of an item. Folds spelling only; different words or numbers always mean a different item. */
export const itemKey = (name) =>
  normalize(name).replace(/[^\p{L}\p{N}]+/gu, ' ').replace(/(^| )3 ?d(?= |$)/g, '$1ثري دي').trim();

const newestFirst = (a, b) => b.recordedAt.localeCompare(a.recordedAt) || b.seq - a.seq;

/** Previous prices of this item in this unit, newest first. The invoice being edited is not its own history. */
export function historyFor(records, name, unit, invoiceId) {
  const key = itemKey(name);
  return records.filter((r) => r.itemKey === key && r.unit === unit && r.invoiceId !== invoiceId).sort(newestFirst);
}

/**
 * null when there is nothing to say, otherwise { level, usual, seenBefore }.
 *   level 'changed'  -> differs from the last price
 *   level 'unusual'  -> differs by half or more: possibly a mis-heard number
 */
export function checkPrice(history, price) {
  const now = priceToHalalas(price);
  if (now === null || !history.length) return null;
  const usual = history[0].price, was = priceToHalalas(usual);
  if (now === was) return null;
  const diff = now > was ? now - was : was - now;
  const seen = history.find((r) => priceToHalalas(r.price) === now);
  return { usual, level: diff * 2n >= was ? 'unusual' : 'changed', seenBefore: seen?.recordedAt ?? null };
}

/** Do two words differ by at most one letter (added, dropped or replaced)? */
function oneLetterApart(a, b) {
  if (a.length > b.length) [a, b] = [b, a];
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return a.slice(a.length === b.length ? i + 1 : i) === b.slice(i + 1);
}

/** Spelling slip only: same words in the same order, at most one of them off by one letter, all numbers identical. */
function almostSame(a, b) {
  const bare = (s) => s.split(' ').map((w) => w.replace(/^ال(?=.{3})/, ''));
  const x = bare(a), y = bare(b);
  if (x.join('') === y.join('')) return true;
  if (x.length !== y.length) return false;
  const different = x.map((w, i) => [w, y[i]]).filter(([v, w]) => v !== w);
  return different.length === 1 && different[0].every((w) => w.length >= 4 && !/\d/.test(w)) && oneLetterApart(...different[0]);
}

/** A known item spelled almost the same. A suggestion only: the employee decides, items are never merged. */
export function similarItem(records, name) {
  const key = itemKey(name);
  if (key.length < 3 || records.some((r) => r.itemKey === key)) return null;
  return records.findLast((r) => almostSame(r.itemKey, key))?.name ?? null;
}
