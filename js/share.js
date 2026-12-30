// Turning a finished invoice into WhatsApp text or a PNG. Uses the same totals as the screen (money.js).
import { lineTotal, grandTotal, formatMoney, priceToHalalas, normalizeDecimal, QTY_DECIMALS } from './money.js';
import { unitLabel } from './arabic.js';

function rows(items) {
  return items.map((it) => {
    const qty = normalizeDecimal(it.qty, QTY_DECIMALS);
    return {
      name: it.name.trim(),
      qty: `${qty} ${unitLabel(it.unit, qty)}`,
      price: formatMoney(priceToHalalas(it.price)),
      total: formatMoney(lineTotal(it.qty, it.price)),
    };
  });
}

export function invoiceText(items) {
  const body = rows(items).map((r, i) =>
    `${i + 1}. *${r.name}*\nالكمية: ${r.qty}\nسعر الوحدة: ${r.price} ريال\nالإجمالي: ${r.total} ريال`);
  return ['*فاتورة*', ...body, `*الإجمالي الكلي: ${formatMoney(grandTotal(items))} ريال*`].join('\n\n');
}

/** Opens the Android share sheet (choose WhatsApp), or WhatsApp directly where sharing is unsupported. Returns false if cancelled. */
export async function shareText(text) {
  if (navigator.share) {
    try { await navigator.share({ text }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = `https://wa.me/?text=${encodeURIComponent(text)}`;
  if (!window.open(url, '_blank')) location.href = url;
  return true;
}

const FONT = '"Plex Arabic", "Noto Sans Arabic", Tahoma, sans-serif';

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (let word of text.split(/\s+/)) {
    while (ctx.measureText(word).width > width) { // one endless word
      let n = word.length;
      while (n > 1 && ctx.measureText(word.slice(0, n)).width > width) n--;
      if (line) { lines.push(line); line = ''; }
      lines.push(word.slice(0, n)); word = word.slice(n);
    }
    const joined = line ? `${line} ${word}` : word;
    if (ctx.measureText(joined).width > width) { lines.push(line); line = word; } else line = joined;
  }
  if (line) lines.push(line);
  return lines;
}

export async function invoicePng(items) {
  await Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 40px "Plex Arabic"`, 'فاتورة 123')));
  const W = 1080, M = 56, HEAD = 170, COLS = 84, LINE = 54, PAD = 26, FOOT = 190;
  const col = { name: W - M - 24, qty: 555, price: 345, total: M + 24 }; // RTL: name on the right, total on the left
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const font = (weight, size) => { ctx.font = `${weight} ${size}px ${FONT}`; };

  font(700, 38);
  const list = rows(items).map((r) => ({ ...r, lines: wrap(ctx, r.name, col.name - col.qty - 110) }));
  const heights = list.map((r) => r.lines.length * LINE + PAD * 2);
  const H = HEAD + COLS + heights.reduce((a, b) => a + b, 0) + FOOT + M;
  const scale = Math.min(1, 16000 / H); // browser canvas limit, for extremely long invoices
  canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
  ctx.scale(scale, scale);
  ctx.direction = 'rtl'; ctx.textBaseline = 'middle';

  const put = (text, x, y, align, color, weight, size, maxWidth) => {
    font(weight, size); ctx.textAlign = align; ctx.fillStyle = color; ctx.fillText(text, x, y, maxWidth);
  };
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  put('فاتورة', W - M, HEAD / 2 + 6, 'right', '#14211d', 700, 68);

  let y = HEAD;
  ctx.fillStyle = '#e7efec'; ctx.fillRect(M, y, W - M * 2, COLS);
  const mid = y + COLS / 2;
  put('الصنف', col.name, mid, 'right', '#33453f', 700, 32);
  put('الكمية', col.qty, mid, 'center', '#33453f', 700, 32);
  put('سعر الوحدة', col.price, mid, 'center', '#33453f', 700, 32);
  put('الإجمالي', col.total, mid, 'left', '#33453f', 700, 32);
  y += COLS;

  list.forEach((r, i) => {
    r.lines.forEach((l, n) => put(l, col.name, y + PAD + LINE * (n + 0.5), 'right', '#14211d', 700, 38));
    const c = y + heights[i] / 2;
    put(r.qty, col.qty, c, 'center', '#14211d', 400, 36, 200);
    put(r.price, col.price, c, 'center', '#14211d', 400, 36, 180);
    put(r.total, col.total, c, 'left', '#14211d', 700, 38, 180);
    y += heights[i];
    ctx.fillStyle = '#d5dedb'; ctx.fillRect(M, y - 1, W - M * 2, 2);
  });

  y += 36;
  ctx.fillStyle = '#0b4f43'; ctx.fillRect(M, y, W - M * 2, FOOT - 36);
  put('الإجمالي الكلي', col.name, y + (FOOT - 36) / 2, 'right', '#fff', 700, 44);
  put(`${formatMoney(grandTotal(items))} ريال`, col.total, y + (FOOT - 36) / 2, 'left', '#fff', 700, 68, 560);

  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('png'))), 'image/png'));
}

export function downloadBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
