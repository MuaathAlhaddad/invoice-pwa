// Real-browser test (phone size). Needs Playwright with Chromium:  node tests/e2e.js [screenshot-dir]
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve } from 'node:path';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const shots = process.argv[2];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  try { const b = await readFile('.' + (p === '/' ? '/index.html' : p)); r.writeHead(200, { 'content-type': TYPES[extname(p) || '.html'] }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(0);
await new Promise((r) => server.once('listening', r));
const url = `http://localhost:${server.address().port}/`;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 360, height: 780 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, acceptDownloads: true });
await ctx.addInitScript(() => { navigator.vibrate = () => { window.buzzes = (window.buzzes ?? 0) + 1; return true; }; navigator.share = async (d) => { if (window.cancelShare) throw new DOMException('x', 'AbortError'); (window.shared ??= []).push(d.text); }; });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
let accept = true; page.on('dialog', (d) => (accept ? d.accept() : d.dismiss()));

const open = async () => { await page.goto(url); await page.waitForSelector('html[data-ready]'); };
const dictate = async (s) => { await page.fill('#dictation', s); await page.click('#analyze'); };
const row = (n) => page.locator('.item').nth(n);
const field = (n, f) => row(n).locator(`[data-field=${f}]`);
const grand = () => page.locator('#grand').textContent();
const tap = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click();
const canShare = async () => !(await page.locator('#whatsapp').isDisabled());
const calc = async (s) => { for (const k of s) await page.click(`#keys button[value="${k}"]`); };
const result = () => page.locator('#calc-result').textContent();
const ops = () => page.locator('#history li');
const resize = async (size) => { await page.waitForTimeout(200); await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()); await page.setViewportSize(size); }; // a full-screen window cannot be resized
const shot = (n) => shots && page.screenshot({ path: resolve(shots, `${n}.png`), fullPage: true });
const step = async (name, fn) => { await fn(); console.log('✓', name); };
const THREE = 'نص درزن سيارة ثري دي بثلاثين ريال درزنين سبحة بثلاثين ريال ثلاث حبات عطر بعشرة';

try {
  await open();
  await shot('1-empty');
  await step('multiple items, totals, review required before sharing', async () => {
    await dictate(THREE);
    assert.equal(await page.locator('.item').count(), 3);
    assert.equal(await grand(), '105 ريال');
    assert.equal(await page.inputValue('#dictation'), '');
    assert.equal(await canShare(), false);
    await page.check('#reviewed');
    assert.equal(await canShare(), true);
    await shot('2-items');
  });
  await step('editing recalculates at once and requires a new review', async () => {
    await field(2, 'qty').fill('5'); await field(2, 'price').fill('3');
    assert.equal(await row(2).locator('.f-total output').textContent(), '15');
    assert.equal(await grand(), '90 ريال');
    assert.equal(await canShare(), false);
    await field(2, 'price').fill('');
    assert.match(await grand(), /غير مكتمل/);
    assert.equal(await page.locator('#reviewed').isDisabled(), true);
    await field(2, 'price').fill('10'); await field(2, 'qty').fill('٣');
    assert.equal(await grand(), '105 ريال');
  });
  await step('delete and undo', async () => {
    await tap('حذف', row(0)); assert.equal(await grand(), '90 ريال');
    await tap('تراجع'); assert.equal(await grand(), '105 ريال');
    assert.equal(await field(0, 'name').inputValue(), 'سيارة ثري دي');
  });
  await step('text not yet analysed blocks sharing', async () => {
    await page.check('#reviewed'); await page.fill('#dictation', 'حبتين قلم بريال');
    assert.equal(await canShare(), false); await page.fill('#dictation', '');
  });
  await step('draft survives the app being closed', async () => { await page.waitForTimeout(200); await open(); assert.equal(await grand(), '105 ريال'); });
  await step('cancelled share teaches no prices', async () => {
    await page.evaluate(() => { window.cancelShare = true; });
    await page.check('#reviewed'); await page.click('#whatsapp'); await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => new Promise((r) => { indexedDB.open('invoice-calculator').onsuccess = (e) => { e.target.result.transaction('prices').objectStore('prices').count().onsuccess = (c) => r(c.target.result); }; })), 0);
    await page.evaluate(() => { window.cancelShare = false; });
  });
  await step('WhatsApp share', async () => {
    await page.click('#whatsapp'); await page.waitForFunction(() => window.shared?.length);
    const text = await page.evaluate(() => window.shared[0]);
    assert.match(text, /الإجمالي الكلي: 105 ريال/); if (shots) console.log(text);
  });
  await step('new invoice clears items', async () => { await page.waitForTimeout(100); await tap('فاتورة جديدة'); assert.equal(await page.locator('.item').count(), 0); });
  await step('unchanged price: no warning; changed price: warning', async () => {
    await dictate('درزن سيارة ثري دي بثلاثين ريال'); assert.equal(await page.locator('.issue').count(), 0);
    await dictate('درزن سياره ثري دي بعشرين ريال');
    assert.match(await row(1).locator('.issue').textContent(), /السعر المعتاد لهذا الصنف 30 ريال، بينما السعر المدخل 20 ريال/);
    assert.equal(await page.locator('#reviewed').isDisabled(), true);
    await shot('3-price-warning');
    await tap('استخدام السعر السابق', row(1)); assert.equal(await field(1, 'price').inputValue(), '30');
    await field(1, 'price').fill('20'); await tap('اعتماد السعر الجديد', row(1));
    assert.equal(await page.locator('#reviewed').isDisabled(), false);
    await field(1, 'price').fill('2');
    assert.equal(await row(1).locator('.issue.unusual').count(), 1, 'approval covers only the approved price');
  });
  await step('dismissing the "new invoice" question keeps the invoice', async () => {
    accept = false; await tap('فاتورة جديدة'); assert.equal(await page.locator('.item').count(), 2);
    accept = true; await tap('فاتورة جديدة'); assert.equal(await page.locator('.item').count(), 0);
  });
  await step('similar name is only suggested', async () => {
    await dictate('درزن سيارا ثري دي بخمسين ريال');
    assert.equal(await row(0).locator('.issue.unusual').count(), 0);
    await tap('استخدام الاسم المحفوظ', row(0));
    assert.equal(await row(0).locator('.issue.unusual').count(), 1);
    await tap('فاتورة جديدة');
  });
  await step('missing price, missing unit, unknown text all block', async () => {
    await dictate('حبتين قلم، 3 دفاتر بخمسة، السلام عليكم');
    await shot('4-problems');
    assert.equal(await page.locator('#unparsed li').count(), 1);
    await tap('تجاهل'); await tap('نعم، حبة', row(1));
    assert.equal(await page.locator('#reviewed').isDisabled(), true);
    await field(0, 'price').fill('1.5');
    assert.equal(await page.locator('#reviewed').isDisabled(), false);
    assert.equal(await grand(), '18 ريال');
  });
  await step('unknown text can become an item', async () => {
    await dictate('مسطرة'); await tap('إضافة كصنف');
    assert.equal(await field(2, 'name').inputValue(), 'مسطرة'); await tap('حذف', row(2));
  });
  await step('no sideways scrolling at 320px', async () => {
    await resize({ width: 320, height: 700 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await resize({ width: 360, height: 780 });
  });
  await step('modes: icons only, active one marked, invoice untouched by switching', async () => {
    assert.equal((await page.locator('#modes').textContent()).trim(), '');
    const before = await page.locator('main').first().innerHTML();
    await page.click('#mode-calculator');
    assert.equal(await page.locator('#dictation').isVisible(), false); assert.equal(await page.locator('#keys').isVisible(), true);
    assert.equal(await page.getAttribute('#mode-calculator', 'aria-pressed'), 'true'); assert.equal(await page.getAttribute('#mode-invoice', 'aria-pressed'), 'false');
    await page.click('#mode-invoice');
    assert.equal(await page.locator('main').first().innerHTML(), before); assert.equal(await grand(), '18 ريال');
    await page.click('#mode-calculator');
  });
  await step('calculator keys', async () => {
    for (const [s, expected] of [['50+30+20=', '100'], ['C5×30=', '150'], ['C200−50=', '150'], ['C9÷2=', '4.5'], ['C.1+.2=', '0.3'], ['C007+1=', '8'],
      ['C5+−3=', '2'], ['C8+2=×3=', '30'], ['C8+2=7+1=', '8'], ['C1..5×2=', '3'], ['C1000×1000=', '1,000,000']]) { await calc(s); assert.equal(await result(), expected, s); }
    await page.waitForTimeout(100); assert.equal(await ops().count(), 13);
    await calc('='); await calc('C5='); await calc('C5+='); await calc('C+='); await calc('C5÷0=');
    assert.match(await page.locator('#calc-preview').textContent(), /القسمة على صفر/); assert.equal(await result(), '5÷0');
    await page.waitForTimeout(100); assert.equal(await ops().count(), 13, 'only completed calculations are saved');
    await calc('2='); assert.equal(await result(), '2.5');
    await calc('C'); assert.equal(await result(), '0');
    const back = async (n) => { while (n--) await page.click('#backspace'); };
    await calc('12+34'); await back(1); assert.equal(await result(), '12+3'); await back(2); assert.equal(await result(), '12');
    await back(2); assert.equal(await result(), '0'); assert.equal(await page.locator('#backspace').isDisabled(), true);
    await calc('2−7=+'); await back(1); assert.equal(await result(), '−5'); await back(1); assert.equal(await result(), '0');
  });
  await step('fast typing: keys act on touch, overlapping fingers lose nothing, answer shown while typing', async () => {
    await calc('C'); const cdp = await ctx.newCDPSession(page);
    const at = async (k, id) => { const b = await page.locator(`#keys button[value="${k}"]`).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, id }; };
    const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    let held = null, id = 0;
    for (const k of '12+34') { // each finger lands before the previous one lifts
      const p = await at(k, id++);
      await touch('touchStart', held ? [held, p] : [p]); if (held) await touch('touchMove', [p]); held = p;
    }
    assert.equal(await result(), '12+34', 'shown before the last finger lifts');
    assert.equal(await page.locator('#calc-preview').textContent(), '46');
    await touch('touchEnd', []); assert.equal(await result(), '12+34', 'lifting does not type again');
    await page.focus('#keys button[value="5"]'); await page.keyboard.press('Enter'); assert.equal(await result(), '12+345');
    await shot('8-typing'); await calc('C');
  });
  await step('cursor: tap between digits, edit there; × parts are highlighted', async () => {
    await calc('C50+5×3'); assert.equal(await page.locator('#calc-result .product').textContent(), '5×3');
    const edge = async (i, side) => { const b = await page.locator('#calc-result .char').nth(i).boundingBox(); await page.touchscreen.tap(side === 'left' ? b.x + 2 : b.x + b.width - 2, b.y + b.height / 2); };
    await edge(1, 'right'); await page.click('#backspace'); await calc('7'); assert.equal(await result(), '57+5×3');
    await shot('9-cursor');
    await edge(3, 'left'); await calc('1'); assert.equal(await result(), '57+15×3'); await calc('='); assert.equal(await result(), '102');
    await page.waitForFunction(() => document.querySelector('#history .expression').textContent === '57+15×3');
    assert.equal(await ops().first().locator('.product').textContent(), '15×3');
    await page.click('#calc-result'); assert.equal(await page.locator('#calc-result .caret').count(), 1, 'tapping a result edits it'); await calc('C');
    await calc('5+='); assert.match(await page.locator('#calc-preview').textContent(), /غير مكتملة/); await calc('C');
  });
  await step('every calculator button vibrates; full screen only in calculator mode', async () => {
    await calc('C'); await page.evaluate(() => { window.buzzes = 0; });
    await calc('789×456−123+0.=÷'); await page.click('#backspace'); await page.click('#history-toggle'); await page.click('#history-toggle');
    assert.equal(await page.evaluate(() => window.buzzes), 19);
    await calc('C');
    await page.waitForFunction(() => document.fullscreenElement); await page.click('#mode-invoice');
    await page.waitForFunction(() => !document.fullscreenElement); assert.equal(await page.locator('#history-toggle').isVisible(), false);
    await page.click('#mode-calculator');
    const icon = await page.locator('#history-toggle').boundingBox(); assert.ok(icon.x < 20 && icon.y < 20);
  });
  await step('calculator fills the screen without scrolling', async () => {
    for (const [width, height] of [[360, 780], [320, 560], [412, 915], [1100, 800]]) {
      await resize({ width, height });
      assert.ok(await page.evaluate(() => { const d = document.documentElement; return d.scrollHeight <= innerHeight && d.scrollWidth <= innerWidth && document.querySelector('#keys').getBoundingClientRect().bottom > innerHeight - 20; }), `${width}x${height}`);
      if (shots) await page.screenshot({ path: resolve(shots, `calc-${width}.png`) });
    }
    await resize({ width: 360, height: 780 });
  });
  await step('history: operation, result, local time, optional label, kept after reopening', async () => {
    const before = Date.now(); await calc('50+30+20=');
    const first = ops().first(); await page.waitForFunction(() => document.querySelector('#history .expression').textContent === '50+30+20');
    assert.equal(await first.locator('.result').textContent(), '=100');
    const [dd, mm, yy, h, m] = (await first.locator('time').textContent()).match(/\d+/g).map(Number);
    const at = new Date(yy, mm - 1, dd, h, m).getTime(); assert.ok(at > before - 60001 && at <= Date.now());
    await shot('6-calculator'); await page.click('#history-toggle'); assert.equal(await page.locator('#keys').isVisible(), false);
    await first.locator('input').fill('بيع ألعاب'); await shot('7-history');
    await page.click('#history-toggle'); assert.equal(await page.locator('#history').isVisible(), false);
    await calc('C5×30='); await page.waitForTimeout(200);
    await open(); assert.equal(await page.locator('#dictation').isVisible(), true); await page.click('#mode-calculator');
    await ops().first().waitFor({ state: 'attached' }); assert.equal(await ops().count(), 19);
    assert.equal(await ops().nth(0).locator('input').inputValue(), ''); assert.equal(await ops().nth(1).locator('input').inputValue(), 'بيع ألعاب');
  });
  await step('history limits: 48 hours and latest 200', async () => {
    const fill = (n, age) => page.evaluate(([n, age]) => new Promise((r) => { indexedDB.open('quick-calculator').onsuccess = (e) => {
      const tx = e.target.result.transaction('operations', 'readwrite'), s = tx.objectStore('operations'); s.clear();
      for (let i = 1; i <= n; i++) s.add({ expression: `${i} + 0`, result: `${i}`, at: Date.now() - age }); tx.oncomplete = r; }; }), [n, age]);
    await fill(200, 0); await open(); await page.click('#mode-calculator'); await ops().first().waitFor({ state: 'attached' }); assert.equal(await ops().count(), 200);
    await calc('7+7='); await page.waitForFunction(() => document.querySelector('#history .expression').textContent === '7+7');
    assert.equal(await ops().count(), 200); assert.equal(await ops().last().locator('.expression').textContent(), '2+0');
    await fill(3, 48 * 3600e3 + 1000); await open(); await page.click('#mode-calculator'); await page.waitForTimeout(100); assert.equal(await ops().count(), 0);
    await fill(1, 48 * 3600e3 - 60000); await open(); await page.click('#mode-calculator'); await ops().first().waitFor({ state: 'attached' }); assert.equal(await ops().count(), 1);
    await resize({ width: 320, height: 700 }); await calc('C999999999999999×999999999999999=');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)); await resize({ width: 360, height: 780 });
    await page.click('#mode-invoice');
  });
  await step('OFFLINE: reload, price memory, calculation and PNG with the server gone', async () => {
    await tap('فاتورة جديدة'); await page.waitForTimeout(200); await page.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    server.close(); server.closeAllConnections(); await ctx.setOffline(true);
    await open();
    await page.click('#mode-calculator'); const n = await ops().count(); await calc('C12×3='); assert.equal(await result(), '36');
    await page.waitForTimeout(200); await open(); await page.click('#mode-calculator'); await ops().first().waitFor({ state: 'attached' }); assert.equal(await ops().count(), n + 1);
    await page.click('#mode-invoice');
    await dictate('نص درزن سيارة ثري دي بسبعين ريال، درزنين سبحة خشب زيتون كبيرة مع علبة هدية فاخرة ب30 ريال، ثلاث حبات عطر بعشرة');
    await tap('اعتماد السعر الجديد', row(0)); await tap('نعم، صحيح', row(1));
    assert.equal(await grand(), '125 ريال');
    await page.check('#reviewed');
    const [d] = await Promise.all([page.waitForEvent('download'), page.click('#save-image')]);
    assert.match(d.suggestedFilename(), /^invoice-\d{8}-\d{6}\.png$/);
    const b = await readFile(await d.path());
    assert.equal(b.subarray(1, 4).toString(), 'PNG'); assert.equal(b.readUInt32BE(16), 1080);
    if (shots) await d.saveAs(resolve(shots, 'invoice.png'));
  });
  await step('approved change becomes the usual price, old one kept in history', async () => {
    await page.waitForTimeout(100); await tap('فاتورة جديدة'); await dictate('درزن سيارة ثري دي بسبعين ريال');
    assert.equal(await page.locator('.issue').count(), 0);
    await field(0, 'price').fill('30'); assert.match(await row(0).locator('.issue').textContent(), /المعتاد لهذا الصنف 70 .*سبق استخدام 30/);
  });
  if (shots) { await resize({ width: 1100, height: 800 }); await shot('5-desktop'); }
  assert.deepEqual(errors.filter((e) => !/ERR_INTERNET|ERR_FAILED/.test(e)), []);
  console.log('ALL PASSED');
} catch (e) { console.error('FAILED', e); process.exitCode = 1; await shot('fail'); }
await browser.close(); server.close();
