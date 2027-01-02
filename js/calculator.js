// Mode selector and quick calculator screen. Knows nothing about invoices or prices.
import { evaluate, parse, edit, withCommas, formatNumber, formatTokens, formatTime, outdated } from './calc.js';

const $ = (id) => document.getElementById(id);

const vibrate = () => navigator.vibrate?.(30);

/**
 * Draw an expression. Parts with × get a light background (5×3 = 5 items at 3 riyals).
 * With a cursor position, each character can be tapped and the cursor is shown.
 */
function setExpression(el, expression, cursor = null) {
  const text = expression.replace(/[, ]/g, '');
  const chars = withCommas(text);
  const caret = () => Object.assign(document.createElement('i'), { className: 'caret' });
  el.replaceChildren();
  let at = 0;
  for (const part of text.match(/[+−]|[^+−]+/g) ?? []) {
    const box = document.createElement('span');
    if (part.includes('×')) box.className = 'product';
    for (const c of part) {
      if (at && '+−×÷'.includes(c)) box.append(document.createElement('wbr')); // wrap here, never inside a number
      if (at === cursor) box.append(caret());
      if (cursor === null) box.append(chars[at]);
      else box.append(Object.assign(document.createElement('span'), { className: 'char', textContent: chars[at] }));
      at++;
    }
    el.append(box);
  }
  if (cursor === text.length && cursor) el.append(caret());
}

/* ---------- Modes ---------- */

const MODES = { 'mode-invoice': document.querySelector('main'), 'mode-calculator': $('calculator') };
const scrolls = {};
let mode = 'mode-invoice';
for (const id of Object.keys(MODES)) $(id).addEventListener('click', () => {
  vibrate();
  if (id === mode) return;
  scrolls[mode] = scrollY;
  mode = id;
  for (const [key, screen] of Object.entries(MODES)) {
    screen.hidden = key !== mode;
    $(key).setAttribute('aria-pressed', String(key === mode));
  }
  document.body.classList.toggle('calculating', mode === 'mode-calculator');
  $('history-toggle').hidden = mode !== 'mode-calculator';
  // Hide the phone's and the browser's bars while calculating; where not supported, nothing changes.
  if (mode === 'mode-calculator') document.documentElement.requestFullscreen?.().catch(() => {});
  else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  scrollTo(0, scrolls[mode] ?? 0);
});

/* ---------- History: its own database, separate from invoices and prices ---------- */

let dbPromise;
const openDb = () => (dbPromise ??= new Promise((resolve, reject) => {
  const req = indexedDB.open('quick-calculator', 1);
  req.onupgradeneeded = () => req.result.createObjectStore('operations', { keyPath: 'id', autoIncrement: true });
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
}));

async function write(work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('operations', 'readwrite');
    let result;
    work(tx.objectStore('operations'), (v) => { result = v; });
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

/** Save an operation (if given), delete what is outdated, and show what remains. */
async function updateHistory(operation) {
  try {
    showHistory(await write((store, done) => {
      if (operation) store.add(operation);
      store.getAll().onsuccess = (e) => {
        const all = e.target.result, old = new Set(outdated(all, Date.now()));
        old.forEach((op) => store.delete(op.id));
        done(all.filter((op) => !old.has(op)));
      };
    }));
  } catch { $('history-error').hidden = false; }
}

const saveLabel = (id, label) => write((store) => {
  store.get(id).onsuccess = (e) => { if (e.target.result) store.put({ ...e.target.result, label }); };
}).catch(() => { $('history-error').hidden = false; });

const rows = new Map(); // id -> <li>; existing rows are kept, so a label being typed is never interrupted
function showHistory(operations) {
  const keep = new Set(operations.map((op) => op.id));
  for (const [id, row] of rows) if (!keep.has(id)) { row.remove(); rows.delete(id); }
  for (const op of operations) {
    if (rows.has(op.id)) continue;
    const row = $('operation').content.firstElementChild.cloneNode(true);
    setExpression(row.querySelector('.expression'), op.expression);
    row.querySelector('.result').textContent = `=${op.result}`;
    row.querySelector('time').textContent = formatTime(op.at);
    const label = row.querySelector('input');
    label.value = op.label ?? '';
    label.addEventListener('input', () => saveLabel(op.id, label.value.trim()));
    label.addEventListener('keydown', (e) => { if (e.key === 'Enter') label.blur(); });
    rows.set(op.id, row);
    $('history').prepend(row);
  }
  $('history-empty').hidden = rows.size > 0;
}

$('history-toggle').addEventListener('click', () => {
  vibrate();
  const open = $('history-panel').hidden;
  $('history-panel').hidden = !open;
  $('keys').hidden = open;
  $('calculator').classList.toggle('history-open', open);
  $('history-toggle').setAttribute('aria-pressed', String(open));
});

/* ---------- Calculator ---------- */

let typed = { text: '', at: 0 }; // the expression and the cursor position in it
let finished = ''; // after "=": the expression that was calculated; typed then holds its result

function show(error = '') {
  const tokens = finished ? null : parse(typed.text);
  const preview = tokens?.length > 2 ? evaluate(tokens) : null;
  setExpression($('calc-expression'), finished);
  const result = $('calc-result');
  setExpression(result, typed.text || '0', finished || !typed.text ? null : typed.at);
  result.classList.toggle('final', !!finished);
  result.classList.toggle('long', result.textContent.length > 11);
  $('calc-preview').textContent = error || (preview === null ? '' : formatNumber(preview));
  $('calc-preview').classList.toggle('error', !!error);
  if (typed.at === typed.text.length) $('calc-display').scrollTop = $('calc-display').scrollHeight;
  $('backspace').disabled = !!finished || !typed.at;
}

function press(key) {
  if (key === '=') {
    const tokens = parse(typed.text);
    if (finished || !typed.text || tokens?.length < 3) return;
    if (!tokens) return show('العملية غير مكتملة');
    const value = evaluate(tokens);
    if (value === null) return show('لا يمكن القسمة على صفر');
    finished = formatTokens(tokens);
    const result = formatNumber(value), text = value.replace('-', '−');
    typed = { text, at: text.length };
    show();
    return updateHistory({ expression: finished, result, at: Date.now() });
  }
  if (key === 'C' || (finished && !'+−×÷'.includes(key))) typed = { text: '', at: 0 };
  finished = '';
  if (key !== 'C') typed = edit(typed, key);
  show();
}

const pressButton = (b) => press(b.value);

// Tap or slide on the expression to move the cursor.
function moveCursor(e) {
  const chars = [...$('calc-result').querySelectorAll('.char')];
  let best = Infinity, at = typed.at;
  chars.forEach((c, i) => {
    const r = c.getBoundingClientRect();
    const dy = Math.max(r.top - e.clientY, e.clientY - r.bottom, 0) * 1000; // the touched line first
    for (const [x, pos] of [[r.left, i], [r.right, i + 1]]) {
      const distance = dy + Math.abs(e.clientX - x);
      if (distance < best) { best = distance; at = pos; }
    }
  });
  if (at !== typed.at) { typed.at = at; show($('calc-preview').classList.contains('error') ? $('calc-preview').textContent : ''); }
}
$('calc-display').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  if (finished) { finished = ''; show(); } // continue by editing the result
  moveCursor(e);
  $('calc-display').setPointerCapture(e.pointerId);
});
$('calc-display').addEventListener('pointermove', (e) => { if ($('calc-display').hasPointerCapture(e.pointerId)) moveCursor(e); });

// Keys act the moment they are touched. Waiting for "click" feels slow and loses taps when fingers overlap.
$('keys').addEventListener('pointerdown', (e) => {
  const b = e.target.closest('button:enabled');
  if (!b || e.button !== 0) return;
  pressButton(b);
  vibrate();
  b.animate([{ filter: 'brightness(.93)' }, { filter: 'none' }], 180);
});
// Keyboard and screen readers send a click without a touch.
$('keys').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b && e.detail === 0) pressButton(b);
});

/* ---------- Start ---------- */

updateHistory();
setInterval(updateHistory, 60_000); // also delete after 48 hours while the app stays open
document.addEventListener('visibilitychange', () => { if (!document.hidden) updateHistory(); });
