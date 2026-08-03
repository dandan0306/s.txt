// ============================================================
// S.txt — Store em memória (para testes) — mesma interface do
// store real de IndexedDB (store-indexeddb.js), só que síncrono
// por baixo, embrulhado em Promises pra bater com a API real.
// ============================================================

(function (root, factory) {
  const mod = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = mod;
  } else {
    root.STXTMemoryStore = mod;
  }
})(typeof self !== 'undefined' ? self : this, function () {

  function createMemoryStore(initialRecords) {
    const data = new Map();
    (initialRecords || []).forEach(r => data.set(r.id, r));
    let counter = 1;

    return {
      async add(record) {
        const id = record.id || ('r' + (counter++) + '-' + Date.now());
        const toSave = { ...record, id };
        data.set(id, toSave);
        return toSave;
      },
      async update(id, changes) {
        const existing = data.get(id);
        if (!existing) throw new Error('Registro não encontrado: ' + id);
        const updated = { ...existing, ...changes, id };
        data.set(id, updated);
        return updated;
      },
      async remove(id) {
        data.delete(id);
      },
      async get(id) {
        return data.get(id) || null;
      },
      async getAll() {
        return Array.from(data.values());
      },
    };
  }

  return { createMemoryStore };
});
