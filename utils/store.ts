/** Keeps work after a reload. Pictures are too big for localStorage, so this uses IndexedDB. */
const open = () =>
  new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('emage', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('work');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction('work', mode);
      const request = action(tx.objectStore('work'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const loadWork = <T,>(key: string): Promise<T | undefined> => run<T | undefined>('readonly', (s) => s.get(key));
export const saveWork = (key: string, value: unknown) => run('readwrite', (s) => s.put(value, key));
