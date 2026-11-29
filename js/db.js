// Stockage local dans le navigateur (IndexedDB) : projets, pages, images, bibliothèque.

const DB_NAME = 'bd-studio';
const DB_VERSION = 1;
let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pages')) {
        const s = db.createObjectStore('pages', { keyPath: 'id' });
        s.createIndex('projectId', 'projectId');
      }
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function wrap(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(stores, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then(r => { result = r; }).catch(reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Transaction annulée'));
  });
}

export const db = {
  async get(store, key) {
    return tx([store], 'readonly', t => wrap(t.objectStore(store).get(key)));
  },
  async getAll(store) {
    return tx([store], 'readonly', t => wrap(t.objectStore(store).getAll()));
  },
  async put(store, value, key) {
    return tx([store], 'readwrite', t => wrap(key === undefined ? t.objectStore(store).put(value) : t.objectStore(store).put(value, key)));
  },
  async del(store, key) {
    return tx([store], 'readwrite', t => wrap(t.objectStore(store).delete(key)));
  },
  async pagesOf(projectId) {
    return tx(['pages'], 'readonly', t => wrap(t.objectStore('pages').index('projectId').getAll(projectId)));
  },
  async blobKeys() {
    return tx(['blobs'], 'readonly', t => wrap(t.objectStore('blobs').getAllKeys()));
  },
  async putMany(entries) {
    // entries : [{store, value, key}]
    const stores = [...new Set(entries.map(e => e.store))];
    if (!stores.length) return;
    return tx(stores, 'readwrite', t => {
      for (const e of entries) {
        const s = t.objectStore(e.store);
        if (e.key === undefined) s.put(e.value); else s.put(e.value, e.key);
      }
    });
  },
  async delMany(entries) {
    const stores = [...new Set(entries.map(e => e.store))];
    if (!stores.length) return;
    return tx(stores, 'readwrite', t => {
      for (const e of entries) t.objectStore(e.store).delete(e.key);
    });
  },
};

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      const already = await navigator.storage.persisted();
      if (!already) await navigator.storage.persist();
    }
  } catch { /* facultatif */ }
}
