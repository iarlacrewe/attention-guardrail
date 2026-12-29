const STORE = "days";

export interface TimelineDay {
  day: number;
  domains: string[];
  spans: [startOffset: number, duration: number, site: number, timezoneOffset: number][];
}

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  return database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("guardrail-timeline", 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        database = undefined;
        db.close();
      };
      db.onclose = () => { database = undefined; };
      resolve(db);
    };
  }).catch((error: unknown) => {
    database = undefined;
    throw error;
  });
}

async function transaction<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export const timelineStore = {
  async get(day: number): Promise<TimelineDay> {
    const value = await transaction("readonly", (store) => store.get(day));
    return value ? JSON.parse(value) : { day, domains: [], spans: [] };
  },
  async all(): Promise<TimelineDay[]> {
    const values = await transaction("readonly", (store) => store.getAll());
    return values.map((value) => JSON.parse(value));
  },
  async put(data: TimelineDay): Promise<void> {
    await transaction("readwrite", (store) => store.put(JSON.stringify(data), data.day));
  },
  async expireBefore(day: number): Promise<void> {
    await transaction("readwrite", (store) => store.delete(IDBKeyRange.upperBound(day, true)));
  },
  async clear(): Promise<void> {
    await transaction("readwrite", (store) => store.clear());
  }
};
