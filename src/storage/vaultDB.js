const DB_NAME = 'cuerda_vault_v1';
const DB_VERSION = 1;
const LS_FALLBACK_KEY = 'cuerda_vault_fallback_v1';

let dbInstance = null;
let useMemoryFallback = false;

function readFallbackStore() {
  try {
    const raw = localStorage.getItem(LS_FALLBACK_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore storage errors
  }
  return { cards: [], seismo: [], prefs: {} };
}

function writeFallbackStore(data) {
  try {
    localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(data));
  } catch {
    // ignore storage errors
  }
}

export function computePunchPattern(text) {
  const clean = String(text || '').trim();
  const cols = [];
  const count = 18;
  for (let i = 0; i < count; i++) {
    const ch = clean.charCodeAt(i % Math.max(1, clean.length)) || (i * 17 + 31);
    const val = ((ch * 31 + i * 13) % 7) + 1;
    cols.push(val);
  }
  return cols;
}

function createId(prefix) {
  const rand = Math.random().toString(36).slice(2, 7);
  return `${prefix}_${Date.now()}_${rand}`;
}

function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  if (typeof indexedDB === 'undefined') {
    useMemoryFallback = true;
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (ev) => {
        const db = ev.target.result;
        if (!db.objectStoreNames.contains('cards')) {
          const cardsStore = db.createObjectStore('cards', { keyPath: 'id' });
          cardsStore.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('seismo')) {
          const seismoStore = db.createObjectStore('seismo', { keyPath: 'id' });
          seismoStore.createIndex('timestamp', 'timestamp', { unique: false });
        }
        if (!db.objectStoreNames.contains('prefs')) {
          db.createObjectStore('prefs', { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        dbInstance = req.result;
        resolve(dbInstance);
      };
      req.onerror = () => {
        useMemoryFallback = true;
        resolve(null);
      };
    } catch {
      useMemoryFallback = true;
      resolve(null);
    }
  });
}

function idbGetAll(storeName) {
  if (useMemoryFallback || !dbInstance) {
    const store = readFallbackStore();
    return Promise.resolve(store[storeName] || []);
  }
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

function idbPut(storeName, item) {
  if (useMemoryFallback || !dbInstance) {
    const store = readFallbackStore();
    if (storeName === 'prefs') {
      store.prefs[item.key] = item.value;
    } else {
      const list = store[storeName] || [];
      const idx = list.findIndex((x) => x.id === item.id);
      if (idx >= 0) list[idx] = item;
      else list.push(item);
      store[storeName] = list;
    }
    writeFallbackStore(store);
    return Promise.resolve(item);
  }
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => resolve(item);
      tx.onerror = () => resolve(item);
    } catch {
      resolve(item);
    }
  });
}

function idbDelete(storeName, key) {
  if (useMemoryFallback || !dbInstance) {
    const store = readFallbackStore();
    if (storeName === 'prefs') {
      delete store.prefs[key];
    } else {
      store[storeName] = (store[storeName] || []).filter((x) => x.id !== key);
    }
    writeFallbackStore(store);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function idbClear(storeName) {
  if (useMemoryFallback || !dbInstance) {
    const store = readFallbackStore();
    store[storeName] = storeName === 'prefs' ? {} : [];
    writeFallbackStore(store);
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function getPref(key, fallback = null) {
  await openDB();
  if (useMemoryFallback || !dbInstance) {
    const store = readFallbackStore();
    return key in store.prefs ? store.prefs[key] : fallback;
  }
  return new Promise((resolve) => {
    try {
      const tx = dbInstance.transaction('prefs', 'readonly');
      const req = tx.objectStore('prefs').get(key);
      req.onsuccess = () => {
        resolve(req.result ? req.result.value : fallback);
      };
      req.onerror = () => resolve(fallback);
    } catch {
      resolve(fallback);
    }
  });
}

export async function setPref(key, value) {
  await openDB();
  return idbPut('prefs', { key, value });
}

export async function initVault() {
  await openDB();
  const alreadySeeded = await getPref('seeded', false);
  const existingCards = await idbGetAll('cards');
  const existingSeismo = await idbGetAll('seismo');

  if (!alreadySeeded && existingCards.length === 0 && existingSeismo.length === 0) {
    const now = Date.now();
    const hourMs = 3600 * 1000;

    const sampleText =
      'Gira el volante para descargar tensión · Cambia a MUELLE para dar cuerda sin reloj';
    await idbPut('cards', {
      id: createId('card'),
      text: sampleText,
      createdAt: now - 2.5 * hourMs,
      punchedPattern: computePunchPattern(sampleText)
    });

    await idbPut('seismo', {
      id: createId('seis'),
      type: 'flywheel',
      timestamp: now - 3.6 * hourMs,
      durationSec: 36,
      peakOmega: 11.2,
      brakeMax: 0.58,
      pins: [],
      label: ''
    });

    await idbPut('seismo', {
      id: createId('seis'),
      type: 'spring',
      timestamp: now - 2.1 * hourMs,
      durationSec: 900,
      peakOmega: 0,
      brakeMax: 0,
      pins: [0.32, 0.68],
      label: ''
    });

    await idbPut('seismo', {
      id: createId('seis'),
      type: 'anchor',
      timestamp: now - 0.85 * hourMs,
      durationSec: 90,
      peakOmega: 0,
      brakeMax: 0,
      pins: [],
      label: 'Abrir cuaderno'
    });

    await setPref('seeded', true);
  } else if (!alreadySeeded) {
    await setPref('seeded', true);
  }
}

export async function getCards() {
  await openDB();
  const list = await idbGetAll('cards');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

export async function addCard(text) {
  await openDB();
  const clean = String(text || '').trim().slice(0, 100);
  if (!clean) return null;
  const card = {
    id: createId('card'),
    text: clean,
    createdAt: Date.now(),
    punchedPattern: computePunchPattern(clean)
  };
  await idbPut('cards', card);
  return card;
}

export async function deleteCard(id) {
  await openDB();
  return idbDelete('cards', id);
}

export async function getSeismoEntries() {
  await openDB();
  const list = await idbGetAll('seismo');
  return list.sort((a, b) => a.timestamp - b.timestamp);
}

export async function addSeismoEntry(entry) {
  await openDB();
  const record = {
    id: createId('seis'),
    type: entry.type || 'flywheel',
    timestamp: entry.timestamp || Date.now(),
    durationSec: Number(entry.durationSec) || 0,
    peakOmega: Number(entry.peakOmega) || 0,
    brakeMax: Number(entry.brakeMax) || 0,
    pins: Array.isArray(entry.pins) ? entry.pins : [],
    label: entry.label ? String(entry.label).slice(0, 48) : ''
  };
  await idbPut('seismo', record);
  return record;
}

export async function purgeSeismo() {
  await openDB();
  await idbClear('seismo');
}
