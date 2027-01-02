# حاسبة الفواتير: Arabic voice invoice calculator (PWA)

Plain HTML/CSS/JavaScript. No framework, build step, backend, account or external service.

## Put it online
Copy this folder to any static **HTTPS** host. Android needs HTTPS to install a PWA.
GitHub Pages: Settings > Pages > Deploy from a branch > `main` / `(root)`. Address: https://muaathalhaddad.github.io/invoice-pwa/
On the phone: open the link in Chrome, then menu > "Add to Home screen" / "Install app". After the first load it works offline.

**After changing any file, raise `VERSION` in `sw.js`**, otherwise phones keep the old copy. The app checks for a new version when opened or brought back to the front, and refreshes itself unless someone is using it (then the next time it is brought back).
Keep the same web address: price history belongs to the address and the browser on each phone.

## How it works
| File | Job |
|---|---|
| `js/arabic.js` | Vocabulary: numbers, units, spelling normalisation. **Add a unit or word here.** |
| `js/parser.js` | Text to items. Never calculates totals. Each word goes to an item or to "نص لم يُفهم". |
| `js/money.js` | All arithmetic, exact integers in halalas (`BigInt`), half-up rounding per line. Grand total = sum of displayed line totals. |
| `js/prices.js` | Price comparison and similar-name suggestions. |
| `js/store.js` | IndexedDB. Swap `localPriceRepository` for a shared database later (two methods). |
| `js/share.js` | WhatsApp text and PNG. |
| `js/app.js` | Screen, validation and the gate before sharing. |
| `js/calc.js` | Quick calculator arithmetic (exact) and history limits: latest 200 operations, 48 hours. |
| `js/calculator.js` | Mode selector, quick calculator screen and its history (own IndexedDB database, separate from invoices and prices). |
| `sw.js` | Offline copy of the app. |

**Dictation:** Wispr Flow types into the text box like a keyboard; the app reads the box when "تحليل الأصناف" is pressed.

**Rules worth knowing**
- The price is per spoken unit: "نص درزن ... بسبعين" = 0.5 × 70. "الحبة بعشرة" with a dozen quantity, or "المجموع ثلاثين", is flagged and the price left empty.
- Price history is per item *and* unit. The usual price is the most recent one. Any difference is questioned; 50% or more is marked "سعر غير معتاد".
- Prices are learned only when a reviewed invoice is shared or saved. Correcting and re-sending that same invoice replaces only its own records.
- The invoice in progress is kept if Android closes the app.

## Tests
`npm test` (logic, including 20,000 random dictations) and `npm run test:e2e` (phone-size Chromium, including offline; needs Playwright).
Run locally: `npm start`, then http://localhost:8080
