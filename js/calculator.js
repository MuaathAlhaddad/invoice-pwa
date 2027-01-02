// Mode selector and quick calculator screen. Knows nothing about invoices or prices.
import { evaluate, formatNumber, formatTokens, formatTime, outdated } from './calc.js';

const $ = (id) => document.getElementById(id);

const vibrate = () => navigator.vibrate?.(30);

/** Long expressions wrap before an operator, never inside a number. */
const setExpression = (el, text) =>
  el.replaceChildren(...text.split(/(?=[+−×÷])/).flatMap((part) => [document.createElement('wbr'), part]));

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

const MAX_DIGITS = 15;
let tokens = []; // number, operator, number, ... numbers are plain strings
let finished = false; // "=" was pressed and tokens holds only the result

function show(expression, result) {
  setExpression($('calc-expression'), expression);
  setExpression($('calc-result'), result);
  const preview = !finished && !expression && tokens.length > 2 && tokens.length % 2 ? evaluate(tokens) : null;
  $('calc-preview').textContent = preview === null ? '' : formatNumber(preview);
  $('calc-result').classList.toggle('final', finished);
  $('calc-result').classList.toggle('long', result.length > 11);
  $('calc-display').scrollTop = $('calc-display').scrollHeight;
  $('backspace').disabled = finished || !tokens.length;
}

function press(key) {
  if (key === 'C') { tokens = []; finished = false; return show('', '0'); }
  const onNumber = tokens.length % 2 === 1;

  if (key === '=') {
    if (finished || !onNumber || tokens.length < 3) return;
    const result = evaluate(tokens);
    const expression = formatTokens(tokens.map((t) => t.replace(/\.$/, '')));
    if (result === null) return show(expression, 'لا يمكن القسمة على صفر');
    tokens = [result];
    finished = true;
    show(expression, formatNumber(result));
    return updateHistory({ expression, result: formatNumber(result), at: Date.now() });
  }

  if ('+−×÷'.includes(key)) {
    if (!tokens.length) return;
    if (onNumber) tokens.push(tokens.pop().replace(/\.$/, ''), key);
    else tokens[tokens.length - 1] = key;
  } else {
    if (finished) tokens = [];
    const current = tokens.length % 2 ? tokens.pop() : '';
    let next = current + key;
    if (key === '.') next = current.includes('.') ? current : `${current || '0'}.`;
    else if (current === '0') next = key;
    tokens.push(next.replace('.', '').length > MAX_DIGITS ? current : next);
  }
  finished = false;
  show('', formatTokens(tokens));
}

function backspace() {
  const last = tokens.pop();
  const rest = tokens.length % 2 ? '' : last.slice(0, -1); // an operator goes whole, a number digit by digit
  if (rest && rest !== '-') tokens.push(rest);
  show('', formatTokens(tokens) || '0');
}

const pressButton = (b) => (b.id === 'backspace' ? backspace() : press(b.value));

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
