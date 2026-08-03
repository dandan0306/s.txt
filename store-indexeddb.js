// ============================================================
// S.txt — Store real (IndexedDB) — mesma interface do
// store-memory.js: add, update, remove, get, getAll (todos async).
// Roda só no navegador (usa window.indexedDB).
// ============================================================

(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  } else {
    root.STXTIndexedDBStore = mod;
  }
})(typeof self !== 'undefined' ? self : this, function () {

  const DB_NAME = 'stxt-db';
  const DB_VERSION = 1;
  const STORE_NAME = 'records';

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);

      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
          // Índices úteis para consultas rápidas sem varrer tudo.
          store.createIndex('by_date', 'date', { unique: false });
          store.createIndex('by_startDate', 'startDate', { unique: false });
          store.createIndex('by_type', 'type', { unique: false });
        }
      };

      req.onsuccess = (event) => resolve(event.target.result);
      req.onerror = (event) => reject(event.target.error);
    });
  }

  function generateId() {
    // Suficiente para uso local (não há sincronização entre dispositivos)
    return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function promisifyRequest(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function createIndexedDBStore() {
    let dbPromise = null;
    function getDb() {
      if (!dbPromise) dbPromise = openDatabase();
      return dbPromise;
    }

    return {
      async add(record) {
        const db = await getDb();
        const id = record.id || generateId();
        const toSave = { ...record, id };
        const tx = db.transaction(STORE_NAME, 'readwrite');
        await promisifyRequest(tx.objectStore(STORE_NAME).add(toSave));
        return toSave;
      },

      async update(id, changes) {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const existing = await promisifyRequest(store.get(id));
        if (!existing) throw new Error('Registro não encontrado: ' + id);
        const updated = { ...existing, ...changes, id };
        await promisifyRequest(store.put(updated));
        return updated;
      },

      async remove(id) {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        await promisifyRequest(tx.objectStore(STORE_NAME).delete(id));
      },

      async get(id) {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readonly');
        const result = await promisifyRequest(tx.objectStore(STORE_NAME).get(id));
        return result || null;
      },

      async getAll() {
        const db = await getDb();
        const tx = db.transaction(STORE_NAME, 'readonly');
        const result = await promisifyRequest(tx.objectStore(STORE_NAME).getAll());
        return result || [];
      },
    };
  }

  return { createIndexedDBStore };
});
