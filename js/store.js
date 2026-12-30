// Local persistence (IndexedDB).
//
// PriceRepository contract, everything the app knows about price storage:
//   load()                       -> Promise<PriceRecord[]>
//   saveInvoice(id, records)     -> Promise<void>   (replaces only THIS invoice's own records)
//   PriceRecord = { id, invoiceId, itemKey, name, unit, price, recordedAt, seq }
// Records are append-only facts with globally unique ids and timestamps, so a future shared
// database only needs another object with these two methods, passed in from app.js.

const DB_NAME = 'invoice-calculator';
let dbPromise;

function openDb() {
  return (dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const prices = req.result.createObjectStore('prices', { keyPath: 'id' });
      prices.createIndex('invoiceId', 'invoiceId');
      prices.createIndex('itemKey', 'itemKey');
      req.result.createObjectStore('state');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

async function run(storeName, mode, work) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    let result;
    work(tx.objectStore(storeName), (v) => { result = v; });
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const localPriceRepository = {
  load: () => run('prices', 'readonly', (s, done) => { s.getAll().onsuccess = (e) => done(e.target.result); }),
  saveInvoice: (invoiceId, records) => run('prices', 'readwrite', (s) => {
    s.index('invoiceId').getAllKeys(invoiceId).onsuccess = (e) => {
      e.target.result.forEach((k) => s.delete(k));
      records.forEach((r) => s.put(r));
    };
  }),
};

/** The invoice in progress, so nothing is lost if Android closes the app. */
export const draft = {
  load: () => run('state', 'readonly', (s, done) => { s.get('draft').onsuccess = (e) => done(e.target.result); }),
  save: (value) => run('state', 'readwrite', (s) => { s.put(value, 'draft'); }),
};
