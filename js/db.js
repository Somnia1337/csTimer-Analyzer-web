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
        const request = operation(tx.objectStore(STORE_NAME));
        tx.oncomplete = () => {
          clearTimeout(timer);
          resolve(request.result);
        };
      } catch (error) {
        fail(error);
      } finally {
        db.close();
      }
    };
  });
}

export function saveReport(snapshot) {
  return transaction("readwrite", (store) => store.put(snapshot, KEY));
}

export function loadReport() {
  return transaction("readonly", (store) => store.get(KEY));
}
