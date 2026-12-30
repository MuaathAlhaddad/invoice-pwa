// Dictated Arabic text -> structured items. Interpretation ONLY: this file never multiplies or totals anything.
//
// Contract: every word of the input ends up in exactly one place, either in an item's `source`
// or in `unparsed`. Doubt is reported as a flag, never resolved silently.
//
// parse(text) -> { items: [{ name, qty, unit, price, source, flags }], unparsed: [string] }
//   qty / price are decimal strings, '' when not found.
//   flag = { type: 'transcription' | 'interpretation', field, message, confirmable }
import {
  normalize, toAsciiDigits, ONES, TEENS, TENS, HUNDREDS, THOUSANDS, FRACTIONS, UNITS, CURRENCY, HALALA,
  PRICE_MARKERS, TOTAL_MARKERS, FILLERS, SUSPICIOUS, WAW_WORDS,
} from './arabic.js';

/* ---------- 1. Tokens ---------- */

const TOKEN = new RegExp([
  '(?<sep>[\\n.،,؛;:!؟?]+)',
  '(?<cur>(?<![\\p{L}])ر\\s?\\.\\s?س\\.?|﷼|\\u20C1)',
  '(?<alnum>[0-9]+[A-Za-z][A-Za-z0-9]*)',
  '(?<num>[0-9٠-٩۰-۹]+(?:[.,٫٬/][0-9٠-٩۰-۹]+)*|[½¼¾])',
  '(?<prefix>(?<![\\p{L}])[وب]{1,2}\\u0640*(?=[0-9٠-٩۰-۹½¼¾]))',
  '(?<word>[\\p{Script=Arabic}\\p{M}\\u0640]+|[\\p{L}][\\p{L}\\p{M}0-9\'-]*)',
  '(?<sym>-(?=[0-9٠-٩])|[^\\s"\'()\\[\\]«»“”‘’–—•*_\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069\\uFE0F-])',
].join('|'), 'gu');

const VULGAR = { '½': 500, '¼': 250, '¾': 750, '1/2': 500, '1/4': 250, '3/4': 750 };

/** Digits -> thousandths, or null when it cannot be represented exactly. */
function digitsToThousandths(raw) {
  if (raw in VULGAR) return VULGAR[raw];
  let s = toAsciiDigits(raw);
  if (s in VULGAR) return VULGAR[s];
  s = s.replace(/٫/g, '.').replace(/٬/g, ',');
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(',', '.');
  const m = /^(\d{1,9})(?:\.(\d{1,3}))?$/.exec(s);
  return m ? Number(m[1]) * 1000 + Number((m[2] ?? '').padEnd(3, '0')) : null;
}

function classify(w) {
  if (ONES.has(w) || TEENS.has(w) || TENS.has(w) || HUNDREDS.has(w) || THOUSANDS.has(w)) return { kind: 'num' };
  if (FRACTIONS.has(w)) return { kind: 'frac', value: FRACTIONS.get(w) };
  if (UNITS.has(w)) return { kind: 'unit', unit: UNITS.get(w) };
  if (CURRENCY.has(w)) return { kind: 'cur' };
  if (HALALA.has(w)) return { kind: 'halala' };
  if (PRICE_MARKERS.has(w)) return { kind: 'marker' };
  if (TOTAL_MARKERS.has(w)) return { kind: 'total' };
  return null;
}

/** Recognise a word, peeling the attached prefixes و (and), ب (for/at), ال / لل (the / per). */
function analyse(raw) {
  const n = normalize(raw);
  const tok = { kind: 'word', w: n, and: false, at: false, def: false };
  if (FILLERS.has(n)) return { ...tok, kind: 'filler' };
  let hit = classify(n);
  if (hit) return { ...tok, ...hit };
  for (const p of ['و', 'ب', 'وب']) {
    const rest = n.slice(p.length);
    if (n.startsWith(p) && (hit = classify(rest))) return { ...tok, ...hit, w: rest, and: p[0] === 'و', at: p.endsWith('ب') };
  }
  const def = /^(و?)(?:ال|لل)(.+)$/.exec(n);
  if (def && UNITS.has(def[2])) return { ...tok, kind: 'unit', unit: UNITS.get(def[2]), w: def[2], and: !!def[1], def: true };
  return tok;
}

function tokenize(text) {
  const out = [];
  let and = false, at = false, start = null;
  const push = (tok, m) => {
    out.push({ ...tok, and: tok.and || and, at: tok.at || at, raw: m[0], start: start ?? m.index, end: m.index + m[0].length });
    and = at = false; start = null;
  };
  const matches = [...text.matchAll(TOKEN)];
  matches.forEach((m, i) => {
    const g = m.groups;
    if (g.sep) return push({ kind: 'sep', newline: m[0].includes('\n') }, m);
    if (g.cur) return push({ kind: 'cur', w: 'ريال' }, m);
    if (g.num) {
      const value = digitsToThousandths(m[0]);
      return push(value === null ? { kind: 'sym' } : { kind: 'digits', value, odd: /[.٫][0-9٠-٩]{3}$/.test(m[0]) }, m);
    }
    if (g.sym) return push({ kind: 'sym' }, m);
    if (g.alnum) {
      const c = /^([0-9]+)(sar|sr)$/i.exec(m[0]);
      if (!c) return push({ kind: 'word', w: normalize(m[0]) }, m);
      push({ kind: 'digits', value: digitsToThousandths(c[1]) }, { 0: c[1], index: m.index });
      return push({ kind: 'cur', w: 'sar' }, { 0: c[2], index: m.index + c[1].length });
    }
    // A detached "و" or "بـ" belongs to the number that follows it.
    const n = normalize(m[0]);
    if (/^(و|ب|وب)$/.test(n)) {
      const next = matches[i + 1];
      const nextTok = next?.groups.word ? analyse(next[0]) : null;
      const attaches = next && (next.groups.num || next.groups.cur || (nextTok && nextTok.kind !== 'word') ||
        (/^[0-9]+(sar|sr)$/i.test(next.groups.alnum ?? '')));
      if (g.prefix || attaches) {
        and ||= n.startsWith('و'); at ||= n.endsWith('ب'); start ??= m.index;
        return;
      }
    }
    push(analyse(m[0]), m);
  });
  return out;
}

/* ---------- 2. Numbers (values in thousandths) ---------- */

/** Spoken or written number at i. `and` on the first token is the caller's business. */
function readNumber(t, i) {
  const first = t[i];
  if (!first) return null;
  if (first.kind === 'digits') return { value: first.value, next: i + 1, words: false, compound: false, odd: first.odd };
  if (first.kind === 'frac') return { value: first.value, next: i + 1, words: true, compound: false, fraction: true };
  if (first.kind !== 'num') return null;

  const plain = (j, map) => (t[j]?.kind === 'num' && !t[j].and && !t[j].at ? map.get(t[j].w) : undefined);
  const joined = (j, map) => (t[j]?.kind === 'num' && t[j].and && !t[j].at ? map.get(t[j].w) : undefined);
  const word = (j, map) => (t[j]?.kind === 'num' ? map.get(t[j].w) : undefined);
  let compound = false;

  // ثلاث أرباع
  if (word(i, ONES) === 3 && ['ارباع', 'اربع'].includes(t[i + 1]?.w) && !t[i + 1].and)
    return { value: 750, next: i + 2, words: true, compound: false, fraction: true };

  const below100 = (j) => {
    const one = word(j, ONES);
    if (one !== undefined) {
      if (plain(j + 1, TEENS) === 10) return [10 + one, j + 2];
      const tens = joined(j + 1, TENS);
      if (tens !== undefined) { compound = true; return [one + tens, j + 2]; }
      return [one, j + 1];
    }
    const v = word(j, TEENS) ?? word(j, TENS);
    return v === undefined ? null : [v, j + 1];
  };
  const below1000 = (j) => {
    let h = word(j, HUNDREDS), k = j + 1;
    if (h === undefined && word(j, ONES) >= 3 && plain(j + 1, HUNDREDS) === 100) { h = word(j, ONES) * 100; k = j + 2; }
    if (h === undefined) return below100(j);
    if (t[k]?.kind === 'num' && t[k].and && !t[k].at) {
      const r = below100(k);
      if (r) { compound = true; return [h + r[0], r[1]]; }
    }
    return [h, k];
  };

  let total = word(i, THOUSANDS), next = i + 1;
  if (total === undefined) {
    const r = below1000(i);
    if (!r) return null;
    [total, next] = r;
    if (plain(next, THOUSANDS) !== 1000) return { value: total * 1000, next, words: true, compound };
    total *= 1000; next++;
  }
  if (t[next]?.kind === 'num' && t[next].and && !t[next].at) {
    const r = below1000(next);
    if (r) { total += r[0]; next = r[1]; compound = true; }
  }
  return { value: total * 1000, next, words: true, compound };
}

/** "ونص" / "وربع" / "إلا ربع" after a number or a unit -> signed thousandths. */
function readFractionTail(t, i) {
  if (t[i]?.kind === 'frac' && t[i].and && !t[i].at) return { delta: t[i].value, next: i + 1 };
  if (t[i]?.w === 'الا' && t[i + 1]?.kind === 'frac') return { delta: -t[i + 1].value, next: i + 2 };
  return null;
}

/* ---------- 3. Quantity and price phrases ---------- */

function readQty(t, i) {
  const u = t[i];
  if (!u || u.at) return null;
  if (u.kind === 'unit' && !u.def) {
    if (u.unit.form === 'many') return { value: null, unit: u.unit.name, next: i + 1, bare: true };
    let value = u.unit.form === 'two' ? 2000 : 1000, next = i + 1;
    const tail = readFractionTail(t, next);
    if (tail && t[tail.next]?.kind !== 'unit') { value += tail.delta; next = tail.next; }
    return { value, unit: u.unit.name, next, bare: u.unit.form === 'one' && value === 1000 };
  }
  const n = readNumber(t, i);
  if (!n) return null;
  let { value, next } = n;
  let tail = n.fraction ? null : readFractionTail(t, next);
  if (tail) { value += tail.delta; next = tail.next; }
  let unit = null;
  if (t[next]?.kind === 'unit' && !t[next].at && !t[next].and && (!t[next].def || n.fraction)) {
    unit = t[next].unit.name; next++;
    if (!tail && !n.fraction && (tail = readFractionTail(t, next)) && t[tail.next]?.kind !== 'unit') { value += tail.delta; next = tail.next; }
  }
  return { value, unit, next, bare: false, numeric: true, odd: n.odd };
}

const isNumber = (tok) => ['num', 'digits', 'frac'].includes(tok?.kind);
const isBoundary = (tok) => !tok || tok.kind === 'sep';

/** An amount of money at i: "سبعين ريال", "خمسة ريال ونص", "50 هللة". */
function readAmount(t, i) {
  const start = t[i];
  if (start?.kind === 'cur' && (start.at || start.w === 'ريالين'))
    return { value: start.w === 'ريالين' ? 2000 : 1000, next: i + 1, currency: true };
  const n = readNumber(t, i);
  if (!n) return null;
  let { value, next } = n, currency = false, doubt = !!n.odd, carry = false;

  const half = () => {
    const tail = readFractionTail(t, next);
    if (!tail) return;
    if (t[tail.next]?.kind === 'unit' && !t[tail.next].def) { doubt = carry = true; return; } // "... ونص درزن": next item, or part of the price?
    value += tail.delta; next = tail.next;
    if (!isBoundary(t[next]) && t[next].kind === 'word') doubt = true;
  };
  if (!n.fraction) half();
  if (t[next]?.kind === 'halala' && !n.fraction) return { value: value / 100, next: next + 1, currency: true, doubt };
  if (t[next]?.kind === 'cur' && !t[next].at) {
    currency = true; next++;
    if (['سعودي', 'سعوديه'].includes(t[next]?.w)) next++;
    if (!n.fraction && !carry) {
      const h = t[next]?.and ? readNumber(t, next) : null;
      if (h && t[h.next]?.kind === 'halala') { value += h.value / 100; next = h.next + 1; }
      else half();
    }
  } else if (n.words) {
    // Without "ريال" or a pause, the end of the price can be confused with the next quantity.
    const after = t[next];
    if (n.compound && (after?.kind === 'word' || (after?.kind === 'unit' && !after.def && after.unit.form !== 'two'))) doubt = carry = true;
    if (after?.kind === 'num' && !after.and && !after.at) {
      const units = (value / 1000) % 10, hundreds = value >= 100000 && (value / 1000) % 100 === 0;
      if ((units && TENS.has(after.w)) || (hundreds && !HUNDREDS.has(after.w))) doubt = carry = true;
    }
  }
  return { value, next, currency, doubt, carry };
}

/** A complete price phrase at i, or null. */
function readPrice(t, i, item) {
  let j = i, unit = null, total = false, explicit = false;
  if (t[j]?.kind === 'marker') { explicit = true; j++; }
  if (t[j]?.kind === 'total') { explicit = total = true; j++; }
  if (t[j]?.kind === 'unit' && !t[j].at && (explicit || t[j].def || (item.hasQty && item.name.length && t[j].unit.form === 'one' && (t[j + 1]?.at || false)))) {
    if (t[j].def) explicit = true;
    unit = t[j].unit.name; j++;
  }
  const a = readAmount(t, j);
  if (!a) return null;
  if (!explicit && !t[j].at && !a.currency) return null;
  if (!t[j].at && t[j].kind === 'cur' && !item.name.length) return null;
  let { next } = a;
  if (t[next]?.kind === 'unit' && t[next].def && !readPrice(t, next, { name: [], hasQty: false })) { unit = t[next].unit.name; next++; }
  else if (t[next]?.kind === 'total' && !readAmount(t, next + 1)) { total = true; next++; }
  return { ...a, next, unit, total };
}

/* ---------- 4. Items ---------- */

const show = (thousandths) => {
  const s = String(Math.floor(thousandths / 1000)), f = String(thousandths % 1000).padStart(3, '0').replace(/0+$/, '');
  return f ? `${s}.${f}` : s;
};

export function parse(input) {
  const text = String(input ?? '');
  const t = tokenize(text);
  const items = [], unparsed = [];
  let item, i = 0, carry = null;

  const fresh = () => { item = { name: [], qty: null, unit: null, hasQty: false, price: null, flags: [], from: null, to: null }; };
  const flag = (type, field, message, confirmable = true) => {
    if (!item.flags.some((f) => f.message === message)) item.flags.push({ type, field, message, confirmable });
  };
  const eat = (next) => { item.from ??= t[i].start; item.to = t[next - 1].end; i = next; };
  const pushName = (next) => { for (let k = i; k < next; k++) item.name.push(t[k]); eat(next); };
  const takeQty = (q) => {
    item.hasQty = true; item.qty = q.value; item.unit = q.unit;
    if (carry) flag('interpretation', 'qty', carry);
    if (q.odd) flag('transcription', 'qty', 'تأكد من الكمية: الرقم المكتوب غير معتاد.');
    carry = null; eat(q.next);
  };

  const finish = () => {
    const done = item;
    const source = done.from === null ? '' : text.slice(done.from, done.to).trim();
    const name = done.name.map((k) => k.raw).join(' ');
    if (source) {
      if (done.price === null && !done.hasQty && !done.priceNote) unparsed.push(source);
      else if (!name && !done.hasQty) unparsed.push(source);
      else {
        if (done.hasQty && done.qty !== null && !done.unit)
          flag('interpretation', 'unit', 'لم تُذكر الوحدة. هل المقصود «حبة»؟');
        done.name.forEach((k, idx) => {
          if (k.kind === 'sym' || k.kind === 'marker' || SUSPICIOUS.has(k.w))
            flag('transcription', 'name', `كلمة أو رمز غير واضح في النص: «${k.raw}». راجع الصنف.`);
          else if (isNumber(k)) flag('interpretation', 'name', `يوجد رقم داخل اسم الصنف: «${k.raw}». هل هو جزء من الاسم؟`);
          else if (idx && (k.kind === 'unit' || k.kind === 'total'))
            flag('interpretation', 'name', `كلمة «${k.raw}» داخل الاسم. هل هذا صنف واحد فقط؟`);
          else if (k.kind === 'word' && k.w?.startsWith('و') && k.w.length >= 4 && !WAW_WORDS.has(k.w))
            flag('interpretation', 'name', `«${k.raw}» قد يكون صنفًا آخر. هل هذا صنف واحد فقط؟`);
        });
        items.push({
          name, source, flags: done.flags,
          qty: done.qty === null ? '' : show(done.qty), unit: done.unit ?? '',
          price: done.price === null ? '' : show(done.price),
        });
      }
    }
    fresh();
  };

  const takePrice = (p) => {
    if (p.total) {
      item.priceNote = true;
      flag('interpretation', 'price', `المبلغ المذكور ${show(p.value)} يبدو إجماليًا وليس سعر الوحدة. أدخل سعر الوحدة.`, false);
    } else if (p.unit && item.unit && p.unit !== item.unit) {
      item.priceNote = true;
      flag('interpretation', 'price', `السعر المذكور ${show(p.value)} للـ«${p.unit}» بينما الكمية بالـ«${item.unit}». أدخل سعر الـ«${item.unit}» أو غيّر الكمية.`, false);
    } else {
      item.price = p.value;
      if (p.unit && item.hasQty) item.unit ??= p.unit;
      if (p.doubt) flag('interpretation', 'price', 'قد يكون جزء من السعر تابعًا لكمية الصنف التالي. تأكد من السعر.');
      if (p.value === 0) flag('interpretation', 'price', 'السعر صفر. هل هذا صحيح؟');
    }
    eat(p.next);
    finish();
    carry = p.carry ? 'قد تكون الكمية اختلطت بسعر الصنف السابق. تأكد من الكمية.' : null;
  };

  fresh();
  while (i < t.length) {
    const tok = t[i], hasName = item.name.length > 0;

    if (tok.kind === 'sep') {
      const next = t[i + 1];
      if (next && item.from !== null && hasName && !readPrice(t, i + 1, item)) {
        if (item.hasQty || !readQty(t, i + 1)) finish();
      }
      carry = null; i++;
      continue;
    }

    const price = readPrice(t, i, item);
    if (price) { takePrice(price); continue; }

    const q = readQty(t, i);
    if (q) {
      const last = isBoundary(t[q.next]) || !!readPrice(t, q.next, { ...item, hasQty: true });
      const clear = q.unit && (!q.bare || q.unit === 'درزن'); // unmistakably the start of a quantity
      if (!item.hasQty) {
        if (!hasName) { takeQty(q); continue; }
        if (last && (q.unit || q.value === 1000)) { takeQty(q); continue; }
        if (clear) {
          finish(); // what came before has neither quantity nor price: it goes to `unparsed`
          carry = 'قبل هذه الكمية كلام لم يُفهم وقد يغيّرها. تأكد من الكمية.';
          continue;
        }
      } else if (hasName && clear) {
        // The previous item never got a price; its number may really have been that price.
        carry = q.numeric ? 'لم يُذكر سعر الصنف السابق، وقد يكون هذا الرقم سعره. تأكد من الكمية.' : null;
        finish(); continue;
      }
      pushName(isNumber(tok) ? Math.max(i + 1, readNumber(t, i)?.next ?? 0) : i + 1);
      continue;
    }

    if (tok.kind === 'filler' && !hasName && !item.hasQty) { eat(i + 1); continue; }
    pushName(i + 1);
  }
  finish();
  return { items, unparsed };
}
