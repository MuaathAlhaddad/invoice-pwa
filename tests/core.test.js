import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { parse } from '../js/parser.js';
import { lineTotal, grandTotal, formatMoney, normalizeDecimal } from '../js/money.js';
import { itemKey, historyFor, checkPrice, similarItem } from '../js/prices.js';
import { evaluate, parse as parseExpression, edit, withCommas, formatTokens, formatTime, outdated, MAX_AGE_MS } from '../js/calc.js';
import { invoiceText } from '../js/share.js';

const brief = (s) => parse(s).items.map((i) => [i.name, i.qty, i.unit, i.price].join('|'));
const clean = (s, expected) => {
  const r = parse(s);
  assert.deepEqual(brief(s), expected, s);
  assert.deepEqual(r.unparsed, [], s);
  assert.deepEqual(r.items.flatMap((i) => i.flags), [], s);
};
const flagged = (s, index, field) => assert.ok(parse(s).items[index].flags.some((f) => f.field === field), `${s} -> ${field}`);

test('the example from the brief', () => {
  clean('نص درزن سيارة ثري دي بسبعين ريال', ['سيارة ثري دي|0.5|درزن|70']);
  assert.equal(formatMoney(lineTotal('0.5', '70')), '35');
});

test('several items in one dictation: spoken, digits, Arabic digits, lines', () => {
  const three = ['سيارة ثري دي|0.5|درزن|70', 'سبحة|2|درزن|30', 'عطر|3|حبة|10'];
  clean('نص درزن سيارة ثري دي بسبعين ريال درزنين سبحة بثلاثين ريال ثلاث حبات عطر بعشرة', three);
  clean('نصف درزن سيارة ثري دي بـ 70 ريال، 2 درزن سبحة بـ30 ريال، و3 حبات عطر بـ 10 ريال.', three);
  clean('½ درزن سيارة ثري دي ب٧٠ ر.س\n٢ درزن سبحة ٣٠ ريال\n٣ حبات عطر بسعر ١٠', three);
  clean('سيارة ثري دي نص درزن بسبعين، سبحة درزنين بثلاثين، عطر ثلاث حبات بعشرة', three);
});

test('quantities and units', () => {
  for (const [s, q] of [['درزن', '1|درزن'], ['نص درزن', '0.5|درزن'], ['ربع درزن', '0.25|درزن'], ['ثلاث أرباع درزن', '0.75|درزن'],
    ['درزن ونص', '1.5|درزن'], ['ثلاثة درزن ونصف', '3.5|درزن'], ['درزنين إلا ربع', '1.75|درزن'], ['حبتين', '2|حبة'], ['نصف كرتون', '0.5|كرتون'],
    ['خمس كراتين', '5|كرتون'], ['خمسة عشر حبة', '15|حبة'], ['اثنعش علبة', '12|علبة'], ['مية وخمسة وعشرين كيس', '125|كيس'], ['١٫٥ كيلو', '1.5|كيلو']])
    clean(`${s} سبحة بثلاثين ريال`, [`سبحة|${q}|30`]);
});

test('prices', () => {
  for (const [s, p] of [['بخمسة وعشرين ريال', '25'], ['بمية وعشرين ريال', '120'], ['بخمسة ونص', '5.5'], ['بخمسة ريال ونص', '5.5'], ['بريالين', '2'], ['بريال', '1'],
    ['بنص ريال', '0.5'], ['بخمسة ريال وخمسين هللة', '5.5'], ['بخمسين هللة', '0.5'], ['بألف ومية وخمسين ريال', '1150'], ['بثلاثة آلاف ريال', '3000'], ['ثلاثمية ريال', '300'],
    ['بـ1,250 ريال', '1250'], ['بـ 7.25', '7.25'], ['سعر الدرزن سبعين', '70'], ['بسبعين ريال الدرزن', '70'], ['70SAR', '70']])
    clean(`درزن سبحة ${s}`, [`سبحة|1|درزن|${p}`]);
});

test('missing information stays empty; nothing is invented', () => {
  assert.deepEqual(brief('حبتين عطر'), ['عطر|2|حبة|']);
  assert.deepEqual(brief('عطر بعشرة'), ['عطر|||10']);
  assert.deepEqual(brief('حبات عطر بعشرة'), ['عطر||حبة|10']);
  assert.deepEqual(brief('درزن سبحة درزن عطر بعشرة'), ['سبحة|1|درزن|', 'عطر|1|درزن|10']);
  assert.deepEqual(brief('3 حبات بعشرة'), ['|3|حبة|10']);
  flagged('3 سيارات بعشرين', 0, 'unit');
});

test('unrecognised text is reported, never dropped', () => {
  assert.deepEqual(parse('السلام عليكم كيف الحال').unparsed, ['السلام عليكم كيف الحال']);
  assert.deepEqual(parse('درزن سبحة بثلاثين ريال بستين ريال').unparsed, ['بستين ريال']);
  assert.deepEqual(parse('سبحة 3 حبات عطر بعشرة').unparsed, ['سبحة']);
  assert.deepEqual(parse('ثلث درزن سبحة بثلاثين').unparsed, ['ثلث']);
  flagged('ثلث درزن سبحة بثلاثين', 0, 'qty');
});

test('doubtful readings are flagged', () => {
  flagged('درزن قلم بخمسة وعشرين درزن سبحة بثلاثة', 0, 'price');
  flagged('درزن قلم بخمسة وعشرين درزن سبحة بثلاثة', 1, 'qty');
  flagged('ثلاث حبات عطر عشرة درزن سبحة بثلاثين', 1, 'qty');
  flagged('3 حبات عطر 5 سبحة بعشرة', 0, 'name');
  flagged('3 حبات صحن وملعقة بعشرة', 0, 'name');
  flagged('درزن سيارات الحبة بعشرة', 0, 'price');
  assert.equal(parse('درزن سيارات الحبة بعشرة').items[0].price, '');
  flagged('3 حبات عطر المجموع ثلاثين ريال', 0, 'price');
  assert.equal(parse('3 حبات عطر المجموع ثلاثين ريال').items[0].price, '');
});

test('PROPERTY: every word of any input is accounted for (20,000 random dictations)', () => {
  const words = ('نص ربع نصف درزن درزنين حبة حبات حبتين كرتون الحبة للدرزن سيارة سبحة عطر ثري دي 3D ورد وملعقة بسبعين بثلاثين خمسة عشر وعشرين مية ونص وربع إلا ألف ' +
    'ثلاث ارباع ريال ريالين بريال هللة وخمسين ب بـ و 5 ٧٠ 1/2 1/3 ½ 7.5 1.500 سعر بسعر المجموع لا قصدي كمان ثم ، . \n × + % 70SAR بـ70 و3 السلام ثلث -5').split(' ');
  let seed = 7;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
  const letters = (s) => s.replace(/[\s.،,\n]+/g, '');
  for (let k = 0; k < 20000; k++) {
    const text = Array.from({ length: 1 + rnd(14) }, () => words[rnd(words.length)]).join(' ');
    const r = parse(text);
    const parts = [...r.items.map((i) => i.source), ...r.unparsed];
    assert.equal([...letters(parts.join(''))].sort().join(''), [...letters(text)].sort().join(''), JSON.stringify([text, parts]));
    for (const p of parts) assert.ok(text.includes(p), text);
    for (const i of r.items) for (const v of [i.qty, i.price]) assert.ok(v === '' || /^\d+(\.\d{1,5})?$/.test(v), `${text} -> ${v}`);
  }
});

test('arithmetic is exact', () => {
  assert.equal(formatMoney(lineTotal('5', '3')), '15');
  assert.equal(formatMoney(lineTotal('3', '0.1')), '0.30'); // 0.30000000000000004 in floating point
  assert.equal(formatMoney(lineTotal('3', '1.15')), '3.45');
  assert.equal(formatMoney(lineTotal('0.25', '0.10')), '0.03'); // 2.5 halalas, half up
  assert.equal(lineTotal('', '3'), null); assert.equal(lineTotal('0', '3'), null); assert.equal(lineTotal('-2', '3'), null);
  assert.equal(formatMoney(grandTotal([{ qty: '0.5', price: '70' }, { qty: '2', price: '30' }, { qty: '3', price: '10' }])), '125');
  assert.equal(formatMoney(125000050n), '1,250,000.50');
  assert.equal(normalizeDecimal('٧٫٥', 2), '7.5'); assert.equal(normalizeDecimal('1,250', 2), '1250'); assert.equal(normalizeDecimal('7,5', 2), '7.5');
  assert.equal(normalizeDecimal('1.255', 2), null); assert.equal(normalizeDecimal('abc', 2), null);
});

const rec = (name, unit, price, day, invoiceId = day) => ({ itemKey: itemKey(name), name, unit, price, recordedAt: `2026-01-${day}T00:00:00Z`, seq: 0, invoiceId });

test('price memory', () => {
  const r = [rec('سيارة ثري دي', 'درزن', '20', '01'), rec('سيارة ثري دي', 'درزن', '30', '05')];
  const h = historyFor(r, 'سياره  ثُري دي', 'درزن', 'now');
  assert.equal(h.length, 2);
  assert.equal(checkPrice(h, '30.00'), null);
  assert.equal(checkPrice(h, '32').level, 'changed');
  assert.equal(checkPrice(h, '300').level, 'unusual');
  assert.equal(checkPrice(h, '20').usual, '30');
  assert.ok(checkPrice(h, '20').seenBefore);
  assert.equal(historyFor(r, 'سيارة ثري دي', 'حبة', 'now').length, 0, 'a dozen price is not a piece price');
  assert.equal(historyFor(r, 'سيارة 3D', 'درزن', 'now').length, 2);
  assert.equal(historyFor(r, 'سيارة ثري دي', 'درزن', '05')[0].price, '20', 'an invoice is not its own history');
});

test('similar names are suggested, never merged', () => {
  const r = [rec('سيارة كبيرة', 'حبة', '5', '01'), rec('عطر 1', 'حبة', '5', '01'), rec('سبحة', 'حبة', '5', '01')];
  assert.equal(similarItem(r, 'سياره كبيره'), null);
  assert.equal(similarItem(r, 'سيارة كبيره جدا'), null);
  assert.equal(similarItem(r, 'سيارة صغيرة'), null);
  assert.equal(similarItem(r, 'عطر 2'), null);
  assert.equal(similarItem(r, 'السبحة'), 'سبحة');
  assert.equal(similarItem(r, 'سيارا كبيرة'), 'سيارة كبيرة');
  assert.equal(historyFor(r, 'سيارا كبيرة', 'حبة', 'x').length, 0);
});

test('WhatsApp text', () => {
  const t = invoiceText([{ name: 'سيارة ثري دي', qty: '0.5', unit: 'درزن', price: '70' }, { name: 'عطر', qty: '3', unit: 'حبة', price: '10' }]);
  for (const s of ['سيارة ثري دي', '0.5 درزن', 'سعر الوحدة: 70 ريال', 'الإجمالي: 35 ريال', '3 حبات', 'الإجمالي الكلي: 65 ريال']) assert.ok(t.includes(s), s);
});

test('every app file is available offline', () => {
  const sw = readFileSync('sw.js', 'utf8');
  const files = [...sw.match(/const FILES = \[([\s\S]*?)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of files) assert.ok(existsSync(f), f);
  for (const d of ['js', 'css', 'icons', 'fonts']) for (const f of readdirSync(d)) if (!f.endsWith('.txt')) assert.ok(files.includes(`${d}/${f}`), f);
});

test('quick calculator arithmetic is exact', () => {
  for (const [s, expected] of [
    ['50 + 30 + 20', '100'], ['5 × 30', '150'], ['200 − 50', '150'], ['9 ÷ 2', '4.5'], ['50 + 5 × 3', '65'], ['20 − 12 ÷ 4 − 1', '16'],
    ['0.1 + 0.2', '0.3'], ['1.15 × 100', '115'], ['10 ÷ 3', '3.3333333333'], ['2 ÷ 3', '0.6666666667'], ['10 ÷ 3 × 3', '10'],
    ['50 − 80', '-30'], ['-30 + 30', '0'], ['-30 ÷ 4', '-7.5'], ['10 ÷ -4', '-2.5'], ['0 × 5', '0'], ['50 × 2', '100'],
    ['999999999999999 × 999999999999999', '999999999999998000000000000001'], ['5 ÷ 0', null], ['5 ÷ 0.00', null],
  ]) assert.equal(evaluate(s.split(' ')), expected, s);
  assert.equal(formatTokens(['-1250.50', '×', '1000000']), '−1,250.50×1,000,000');
  assert.equal(formatTime(new Date(2027, 0, 2, 9, 5).getTime()), '02/01/2027 09:05');
});

test('calculator history: 48 hours and latest 200 apply independently', () => {
  const now = Date.now(), make = (n, at) => Array.from({ length: n }, (_, id) => ({ id, at }));
  assert.equal(outdated(make(200, now), now).length, 0);
  assert.deepEqual(outdated(make(203, now), now).map((o) => o.id), [0, 1, 2]);
  assert.equal(outdated(make(1, now - MAX_AGE_MS), now).length, 0);
  assert.equal(outdated(make(3, now - MAX_AGE_MS - 1), now).length, 3);
});

test('editing the expression at the cursor', () => {
  // "|" marks the cursor
  const run = (s, keys) => {
    let st = { text: s.replace('|', ''), at: s.indexOf('|') };
    for (const k of keys) st = edit(st, k);
    return `${st.text.slice(0, st.at)}|${st.text.slice(st.at)}`;
  };
  for (const [from, keys, to] of [
    ['|', '12+34', '12+34|'], ['5|0+30', '5', '55|0+30'], ['50|+30', '⌫⌫7', '7|+30'], ['50|+30', '×', '50×|30'], ['50+|30', '−', '50−|30'],
    ['5|0', '+', '5+|0'], ['5|0', '.', '5.|0'], ['1.5|', '.', '1.5|'], ['|', '.5', '0.5|'], ['|', '007', '7|'], ['|5', '+', '|5'], ['|5', '2', '2|5'],
    ['−|5', '×', '−|5'], ['−5|', '⌫', '|'], ['12+|34', '⌫', '12|34'], ['|12', '⌫', '|12'], ['123456789012345|', '6', '123456789012345|'],
  ]) assert.equal(run(from, keys), to, `${from} ${keys}`);
  assert.deepEqual(parseExpression('−05+5.×.5'), ['-5', '+', '5', '×', '0.5']);
  for (const s of ['', '5+', '+5', '5+×2', '1.5.2', '−']) assert.equal(parseExpression(s), null, s);
  assert.equal(withCommas('1000×1234567.8912+−').join(''), '1,000×1,234,567.8912+−');
  for (let n = 0; n < 20000; n++) { // random keys and cursor jumps never break anything
    let st = { text: '', at: 0 };
    for (let i = 0; i < 12; i++) {
      st = edit({ ...st, at: Math.random() < 0.3 ? Math.floor(Math.random() * (st.text.length + 1)) : st.at }, '0123456789.+−×÷⌫'[Math.floor(Math.random() * 16)]);
      assert.ok(st.at >= 0 && st.at <= st.text.length);
      const t = parseExpression(st.text); if (t) { const r = evaluate(t); assert.ok(r === null || /^-?\d+(\.\d+)?$/.test(r), `${st.text} ${r}`); }
    }
  }
});
