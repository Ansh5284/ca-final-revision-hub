/**
 * Device-Scoped Non-Extractable Vault Key Store (Memory + IndexedDB)
 *
 * Security properties:
 * - Never stores plaintext passwords or raw key bytes in `localStorage` or `sessionStorage`.
 * - Stores ONLY a non-extractable Web Crypto `CryptoKey` (`extractable: false`).
 * - When "Remember me on this device" is checked at login, the non-extractable `CryptoKey`
 *   is structured-cloned into IndexedDB so returning visits automatically encrypt/decrypt
 *   answers, PDFs, and images without asking for the password again.
 * - When "Remember me on this device" is unchecked, the key lives strictly in JS memory
 *   for the current tab and any previously persisted IndexedDB entry for that UID is cleared.
 * - Sign-out always wipes both memory and IndexedDB.
 */

const DB_NAME = 'ca_final_hub_vault_keystore_v1';
const DB_VERSION = 1;
const STORE_NAME = 'master_keys';

interface PersistedKeyRecord {
  uid: string;
  key: CryptoKey;
  keyVersion: number;
  rememberedAt: number;
}

const memoryKeyMap = new Map<string, { key: CryptoKey; keyVersion: number }>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openKeyStoreDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'uid' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open vault keystore DB.'));
  });
}

export async function setActiveVaultKey(params: {
  uid: string;
  key: CryptoKey;
  keyVersion: number;
  rememberOnDevice: boolean;
}): Promise<void> {
  memoryKeyMap.set(params.uid, { key: params.key, keyVersion: params.keyVersion });

  if (!hasIndexedDb()) return;

  try {
    const db = await openKeyStoreDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (params.rememberOnDevice) {
        const record: PersistedKeyRecord = {
          uid: params.uid,
          key: params.key,
          keyVersion: params.keyVersion,
          rememberedAt: Date.now(),
        };
        store.put(record);
      } else {
        store.delete(params.uid);
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to update device keystore.'));
    });
    db.close();
  } catch {
    // Gracefully degrade to in-memory-only if browser blocks IndexedDB (e.g., private browsing)
  }
}

export async function getActiveVaultKey(uid: string): Promise<{
  key: CryptoKey;
  keyVersion: number;
  source: 'memory' | 'indexeddb';
} | null> {
  const fromMem = memoryKeyMap.get(uid);
  if (fromMem) {
    return { key: fromMem.key, keyVersion: fromMem.keyVersion, source: 'memory' };
  }

  if (!hasIndexedDb()) return null;

  try {
    const db = await openKeyStoreDb();
    const record = await new Promise<PersistedKeyRecord | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(uid);
      req.onsuccess = () => resolve(req.result as PersistedKeyRecord | undefined);
      req.onerror = () => reject(req.error || new Error('Failed to read device keystore.'));
    });
    db.close();

    if (record?.key) {
      memoryKeyMap.set(uid, { key: record.key, keyVersion: record.keyVersion || 1 });
      return {
        key: record.key,
        keyVersion: record.keyVersion || 1,
        source: 'indexeddb',
      };
    }
  } catch {
    return null;
  }

  return null;
}

export async function clearPersistedVaultKey(uid?: string): Promise<void> {
  if (uid) {
    memoryKeyMap.delete(uid);
  } else {
    memoryKeyMap.clear();
  }

  if (!hasIndexedDb()) return;

  try {
    const db = await openKeyStoreDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (uid) {
        store.delete(uid);
      } else {
        store.clear();
      }
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to clear device keystore.'));
    });
    db.close();
  } catch {
    // Ignore IndexedDB cleanup errors
  }
}

export async function forgetDeviceVaultKeyOnly(uid: string): Promise<void> {
  if (!hasIndexedDb()) return;
  try {
    const db = await openKeyStoreDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(uid);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Ignore IndexedDB cleanup errors
  }
}
