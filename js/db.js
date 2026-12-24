import { CONFIG } from "./constants.js";

const { NAME, VERSION, STORE_NAME, KEY, TIMEOUT_MS } = CONFIG.DB;

export function readPreference(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePreference(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

// One short-lived connection per report. A blocked open that succeeds after
// the deadline must never start an obsolete write.
function transaction(mode, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(NAME, VERSION);
    let tx;
    let expired = false;
    const timer = setTimeout(() => {
      expired = true;
      reject(new Error("Report cache timed out"));
      if (tx) {
        try {
          tx.abort();
        } catch {
          // Already committing or finished.
        }
      }
    }, TIMEOUT_MS);

    function fail(error) {
      clearTimeout(timer);
      reject(error);
    }

    open.onblocked = () => {
      expired = true;
      fail(new Error("Report cache blocked"));
    };
    open.onerror = () => fail(open.error);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE_NAME)) {
        open.result.createObjectStore(STORE_NAME);
      }
    };
    open.onsuccess = () => {
      const db = open.result;
      try {
        if (expired) return;
        tx = db.transaction(STORE_NAME, mode);
        tx.onabort = tx.onerror = () => fail(tx.error || new Error("Cache transaction aborted"));
        let result;
        operation(tx.objectStore(STORE_NAME), (value) => {
          result = value;
        });
        tx.oncomplete = () => {
          clearTimeout(timer);
          resolve(result);
        };
      } catch (error) {
        fail(error);
      } finally {
        db.close();
      }
    };
  });
}

// Zero denotes an empty database. Existing unversioned reports start at one.
export function revisionOf(saved) {
  return saved?.revision ?? (saved == null ? 0 : 1);
}

// Imports may replace the current report. Edits and automatic loads must still
// be based on the version observed by this tab. Compare and put in one transaction.
export function saveReport(snapshot, expected) {
  return transaction("readwrite", (store, done) => {
    const read = store.get(KEY);
    read.onsuccess = () => {
      const current = revisionOf(read.result);
      if (expected !== undefined && expected !== current) {
        done(null);
        return;
      }
      try {
        const revision = current + 1;
        store.put(snapshot.format === 2 ? { ...snapshot, revision } : snapshot, KEY);
        done(revision);
      } catch {
        store.transaction.abort();
      }
    };
  });
}

export function loadReport() {
  return transaction("readonly", (store, done) => {
    const read = store.get(KEY);
    read.onsuccess = () => done(read.result);
  });
}
