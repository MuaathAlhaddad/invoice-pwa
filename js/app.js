// UI. State lives in `invoice`; refresh() derives every total, warning and button state from it.
import { parse } from './parser.js';
import { UNIT_NAMES } from './arabic.js';
import { normalizeDecimal, lineTotal, grandTotal, formatMoney, QTY_DECIMALS, PRICE_DECIMALS } from './money.js';
import { itemKey, historyFor, checkPrice, similarItem } from './prices.js';
import { localPriceRepository as priceRepository, draft } from './store.js';
import { invoiceText, shareText, invoicePng, downloadBlob } from './share.js';

const $ = (id) => document.getElementById(id);
const el = (tag, className, text) => Object.assign(document.createElement(tag), { className: className ?? '', textContent: text ?? '' });

const newInvoice = () => ({ id: crypto.randomUUID(), items: [], unparsed: [], delivered: false });
let invoice = newInvoice();
let records = []; // price history, kept in memory for instant checks
let busy = false;

/* ---------- Validation: what stops an item from being shared ---------- */

const LABELS = {
  missing: 'معلومة ناقصة',
  transcription: 'نص غير واضح',
  interpretation: 'تأكد من فهم الصنف',
  unusual: 'سعر غير معتاد',
  changed: 'السعر تغيّر',
};

const priceApproval = (it) => [itemKey(it.name), it.unit, normalizeDecimal(it.price, PRICE_DECIMALS)].join('|');

function issuesOf(it) {
  const out = [];
  const missing = (field, message) => out.push({ type: 'missing', field, message });
  const qty = normalizeDecimal(it.qty, QTY_DECIMALS);
  const price = normalizeDecimal(it.price, PRICE_DECIMALS);
  const history = historyFor(records, it.name, it.unit, invoice.id);

  if (!it.name.trim()) missing('name', 'اسم الصنف غير موجود.');
  if (!it.qty.trim()) missing('qty', 'الكمية غير مذكورة.');
  else if (qty === null || qty === '0') missing('qty', 'الكمية غير صحيحة. اكتب رقمًا أكبر من صفر.');
  if (!it.unit && !it.flags.some((f) => f.field === 'unit')) missing('unit', 'الوحدة غير محددة.');
  if (!it.price.trim()) {
    if (!it.flags.some((f) => f.field === 'price' && !f.confirmable)) missing('price', 'السعر غير مذكور.');
    if (history.length) out.push({ type: 'info', message: `السعر السابق لهذا الصنف ${history[0].price} ريال.`, usual: history[0].price });
  } else if (price === null) missing('price', 'السعر غير صحيح. اكتب رقمًا بخانتين عشريتين كحد أقصى.');

  // A name already used on a past invoice needs no second confirmation.
  const known = records.some((r) => r.itemKey === itemKey(it.name) && r.invoiceId !== invoice.id);
  for (const f of it.flags) if (!(f.type === 'interpretation' && f.field === 'name' && known)) out.push({ ...f, flag: f });

  const check = checkPrice(history, it.price);
  if (check) {
    if (it.approvedPrice === priceApproval(it)) out.push({ type: 'done', message: `تم اعتماد السعر الجديد ${price} ريال بدل ${check.usual} ريال.` });
    else {
      let message = `تنبيه: السعر المعتاد لهذا الصنف ${check.usual} ريال، بينما السعر المدخل ${price} ريال. هل تريد اعتماد السعر الجديد؟`;
      if (check.seenBefore) message += ` (سبق استخدام ${price} ريال بتاريخ ${new Date(check.seenBefore).toLocaleDateString('ar-SA-u-ca-gregory-nu-latn')})`;
      else if (check.level === 'unusual') message += ' الفرق كبير، وقد يكون خطأ في الإملاء.';
      out.push({ type: check.level, field: 'price', message, usual: check.usual, approve: true });
    }
  }
  const similar = it.name.trim() && similarItem(records.filter((r) => r.invoiceId !== invoice.id), it.name);
  if (similar) out.push({ type: 'info', message: `يوجد صنف محفوظ باسم مشابه: «${similar}». إن كان هو نفسه فاستخدم الاسم المحفوظ.`, similar });
  return out;
}

const blocks = (issue) => issue.type !== 'info' && issue.type !== 'done';

/** The one gate before sharing. Returns the reason it is closed, or null. */
function blockedReason() {
  if ($('dictation').value.trim()) return 'يوجد نص لم يُحلَّل بعد. اضغط «تحليل الأصناف» أو امسح النص.';
  if (invoice.unparsed.length) return 'يوجد نص لم يُفهم. أضفه كصنف أو تجاهله أولًا.';
  if (!invoice.items.length) return 'لا توجد أصناف في الفاتورة.';
  const bad = invoice.items.filter((it) => issuesOf(it).some(blocks)).length;
  if (bad) return `أصناف تحتاج إلى مراجعة: ${bad}`;
  return null;
}

/* ---------- Rendering ---------- */

function button(text, onClick) {
  const b = el('button', '', text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

function renderIssue(it, issue) {
  const box = el('div', `issue ${issue.type}`);
  if (LABELS[issue.type]) box.append(el('b', '', LABELS[issue.type]));
  box.append(el('span', '', issue.message));
  const buttons = el('div', 'buttons');
  const set = (field, value) => {
    it[field] = value;
    it.row.querySelector(`[data-field="${field}"]`).value = value;
    it.flags = it.flags.filter((f) => f.field !== field);
    changed();
  };
  if (issue.approve) buttons.append(button('اعتماد السعر الجديد', () => { it.approvedPrice = priceApproval(it); changed(); }));
  if (issue.usual) buttons.append(button('استخدام السعر السابق', () => set('price', issue.usual)));
  if (issue.similar) buttons.append(button('استخدام الاسم المحفوظ', () => set('name', issue.similar)));
  if (issue.flag?.field === 'unit') buttons.append(button('نعم، حبة', () => set('unit', 'حبة')));
  else if (issue.flag?.confirmable) buttons.append(button('نعم، صحيح', () => { it.flags = it.flags.filter((f) => f !== issue.flag); changed(); }));
  if (buttons.childElementCount) box.append(buttons);
  return box;
}

function createRow(it) {
  const row = $('row').content.firstElementChild.cloneNode(true);
  const select = row.querySelector('select');
  select.append(new Option('اختر', ''), ...UNIT_NAMES.map((u) => new Option(u, u)));
  for (const input of row.querySelectorAll('[data-field]')) {
    const field = input.dataset.field;
    input.value = it[field];
    input.addEventListener('input', () => {
      it[field] = input.value;
      it.flags = it.flags.filter((f) => f.field !== field); // a corrected field is no longer in doubt
      changed();
    });
  }
  row.querySelector('.source').textContent = `النص: ${it.source}`;
  row.querySelector('.delete').addEventListener('click', () => {
    const at = invoice.items.indexOf(it);
    invoice.items.splice(at, 1);
    row.remove();
    changed();
    const owner = invoice;
    toast(`حُذف «${it.name || 'صنف'}»`, () => {
      if (owner !== invoice || busy) return;
      invoice.items.splice(at, 0, it);
      $('items').insertBefore(row, $('items').children[at] ?? null);
      changed();
    });
  });
  // Not saved with the draft.
  Object.defineProperty(it, 'row', { value: row, enumerable: false, configurable: true });
  return row;
}

function refresh() {
  const { items, unparsed } = invoice;
  for (const it of items) {
    const issues = issuesOf(it);
    const total = lineTotal(it.qty, it.price);
    it.row.classList.toggle('bad', issues.some(blocks));
    it.row.querySelector('.f-total output').textContent = total === null ? '؟' : formatMoney(total);
    for (const input of it.row.querySelectorAll('[data-field]')) {
      const own = issues.filter((x) => x.field === input.dataset.field && blocks(x));
      const invalid = own.some((x) => x.type === 'missing');
      input.classList.toggle('invalid', invalid);
      input.classList.toggle('check', !invalid && own.length > 0);
      input.setAttribute('aria-invalid', String(own.length > 0));
    }
    it.row.querySelector('.issues').replaceChildren(...issues.map((x) => renderIssue(it, x)));
  }

  $('unparsed').hidden = !unparsed.length;
  $('unparsed').querySelector('ul').replaceChildren(...unparsed.map((text, i) => {
    const li = el('li');
    const buttons = el('div', 'buttons');
    buttons.append(
      button('إضافة كصنف', () => { unparsed.splice(i, 1); addItems([{ name: text, qty: '', unit: '', price: '', source: text, flags: [] }]); }),
      button('تجاهل', () => { unparsed.splice(i, 1); changed(); }),
    );
    li.append(el('q', '', text), buttons);
    return li;
  }));

  const incomplete = items.some((it) => lineTotal(it.qty, it.price) === null);
  $('invoice').hidden = !items.length && !unparsed.length;
  $('count').textContent = `(${items.length})`;
  $('grand').replaceChildren(`${formatMoney(grandTotal(items))} ريال`, ...(incomplete ? [el('small', '', 'غير مكتمل')] : []));
  refreshGate();
}

function refreshGate() {
  const reason = blockedReason();
  const reviewed = $('reviewed');
  reviewed.disabled = !!reason;
  if (reason) reviewed.checked = false;
  $('review-text').textContent = `راجعت الأصناف وعددها ${invoice.items.length}، وهي صحيحة وكاملة`;
  $('blocked').textContent = reason ?? '';
  $('whatsapp').disabled = $('save-image').disabled = !!reason || !reviewed.checked || busy;
}

const save = () => draft.save(JSON.parse(JSON.stringify({ ...invoice, text: $('dictation').value }))).catch(storageFailed);

/** Any change to the invoice: totals are recomputed and the employee must review again. */
function changed() {
  invoice.delivered = false;
  $('reviewed').checked = false;
  refresh();
  save();
}

function addItems(list) {
  for (const it of list) { invoice.items.push(it); $('items').append(createRow(it)); }
  changed();
}

let toastTimer;
function toast(message, undo) {
  const [span, btn] = $('toast').children;
  span.textContent = message;
  btn.hidden = !undo;
  btn.onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
}

function storageFailed() {
  $('notice').textContent = 'تعذّر الوصول إلى ذاكرة الأسعار في هذا الجهاز. الحساب يعمل، لكن لن تظهر تنبيهات الأسعار السابقة ولن تُحفظ الأسعار الجديدة.';
  $('notice').hidden = false;
}

/* ---------- Actions ---------- */

$('analyze').addEventListener('click', () => {
  const text = $('dictation').value;
  if (!text.trim()) { $('dictation').focus(); return toast('أملِ الأصناف أولًا.'); }
  const result = parse(text);
  $('dictation').value = ''; // the text now lives in the rows, so pressing twice cannot duplicate items
  $('dictation').blur();
  invoice.unparsed.push(...result.unparsed);
  addItems(result.items);
  (result.unparsed.length ? $('unparsed') : result.items[0]?.row)?.scrollIntoView({ block: 'start' });
  if (!result.items.length && !result.unparsed.length) toast('لم يوجد أي صنف في النص.');
});

$('dictation').addEventListener('input', () => { refreshGate(); save(); });
$('reviewed').addEventListener('change', refreshGate);

/** Prices are learned only from a reviewed invoice that was actually shared or saved. */
async function learnPrices() {
  const recordedAt = new Date().toISOString();
  const mine = invoice.items.map((it, seq) => ({
    id: crypto.randomUUID(), invoiceId: invoice.id, itemKey: itemKey(it.name), name: it.name.trim(),
    unit: it.unit, price: normalizeDecimal(it.price, PRICE_DECIMALS), recordedAt, seq,
  }));
  records = records.filter((r) => r.invoiceId !== invoice.id).concat(mine);
  invoice.delivered = true;
  save();
  await priceRepository.saveInvoice(invoice.id, mine).catch(storageFailed);
}

async function deliver(send) {
  if (busy || blockedReason() || !$('reviewed').checked) return refreshGate();
  busy = true;
  document.querySelector('main').inert = true; // what is shared is exactly what was reviewed
  try { if (await send()) await learnPrices(); }
  catch { toast('تعذّر إكمال العملية. حاول مرة أخرى.'); }
  finally { busy = false; document.querySelector('main').inert = false; refreshGate(); }
}

$('whatsapp').addEventListener('click', () => deliver(() => shareText(invoiceText(invoice.items))));

$('save-image').addEventListener('click', () => deliver(async () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  downloadBlob(await invoicePng(invoice.items),
    `invoice-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`);
  toast('حُفظت صورة الفاتورة في التنزيلات.');
  return true;
}));

$('new-invoice').addEventListener('click', () => {
  if (!invoice.delivered && !confirm('لم تُشارك هذه الفاتورة ولم تُحفظ. هل تريد مسحها وبدء فاتورة جديدة؟')) return;
  invoice = newInvoice();
  $('items').replaceChildren();
  $('dictation').value = '';
  $('toast').hidden = true;
  $('reviewed').checked = false;
  refresh();
  save();
  $('dictation').focus();
  scrollTo(0, 0);
});

/* ---------- Start ---------- */

try {
  const [history, saved] = await Promise.all([priceRepository.load(), draft.load()]);
  records = history;
  if (saved && !$('dictation').value && !invoice.items.length) {
    const { text, ...rest } = saved;
    invoice = rest;
    $('dictation').value = text ?? '';
    for (const it of invoice.items) $('items').append(createRow(it));
  }
  navigator.storage?.persist?.();
} catch { storageFailed(); }
refresh();
document.documentElement.dataset.ready = '';

// A new version is shown by reloading, but never while someone is using the app or sharing.
if ('serviceWorker' in navigator) {
  const sw = navigator.serviceWorker;
  let touched = navigator.userActivation?.hasBeenActive ?? false;
  let controlled = !!sw.controller; // false on the very first visit, which is not an update
  let updated = false;
  const showUpdate = () => { if (updated && !touched && !busy) location.reload(); };
  for (const type of ['pointerdown', 'keydown', 'input']) addEventListener(type, () => { touched = true; }, true);
  sw.addEventListener('controllerchange', () => { updated = controlled; controlled = true; showUpdate(); });
  const registration = sw.register('sw.js').catch(() => {});
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) return;
    touched = false;
    showUpdate();
    (await registration)?.update().catch(() => {});
  });
}
