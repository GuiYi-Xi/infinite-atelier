// Low-level promise wrapper around IndexedDB. One cached connection per origin; every
// helper runs in its own short transaction so callers never hold a transaction across awaits.
export const STORAGE_DB_NAME = "infinite-atelier";
export const STORAGE_DB_VERSION = 1;

export const StoreName = {
    ProjectIndex: "project_index",
    ProjectDocs: "project_docs",
    ProjectViewports: "project_viewports",
    Assets: "assets",
    Blobs: "blobs",
    Thumbs: "thumbs",
    Refs: "refs",
    Meta: "meta",
} as const;

export type StoreNameValue = (typeof StoreName)[keyof typeof StoreName];

let dbPromise: Promise<IDBDatabase> | null = null;

function upgrade(database: IDBDatabase) {
    if (!database.objectStoreNames.contains(StoreName.ProjectIndex)) {
        const store = database.createObjectStore(StoreName.ProjectIndex, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
    }
    if (!database.objectStoreNames.contains(StoreName.ProjectDocs)) database.createObjectStore(StoreName.ProjectDocs, { keyPath: "id" });
    if (!database.objectStoreNames.contains(StoreName.ProjectViewports)) database.createObjectStore(StoreName.ProjectViewports, { keyPath: "id" });
    if (!database.objectStoreNames.contains(StoreName.Assets)) {
        const store = database.createObjectStore(StoreName.Assets, { keyPath: "id" });
        store.createIndex("updatedAt", "updatedAt");
        store.createIndex("kind", "kind");
    }
    if (!database.objectStoreNames.contains(StoreName.Blobs)) database.createObjectStore(StoreName.Blobs, { keyPath: "key" });
    if (!database.objectStoreNames.contains(StoreName.Thumbs)) database.createObjectStore(StoreName.Thumbs, { keyPath: "key" });
    if (!database.objectStoreNames.contains(StoreName.Refs)) database.createObjectStore(StoreName.Refs, { keyPath: "blobKey" });
    if (!database.objectStoreNames.contains(StoreName.Meta)) database.createObjectStore(StoreName.Meta, { keyPath: "key" });
}

export function openStorageDb(): Promise<IDBDatabase> {
    if (typeof indexedDB === "undefined") return Promise.reject(new Error("IndexedDB unavailable"));
    if (!dbPromise) {
        dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open(STORAGE_DB_NAME, STORAGE_DB_VERSION);
            request.onupgradeneeded = () => upgrade(request.result);
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error || new Error("Failed to open storage database"));
            request.onblocked = () => reject(new Error("Storage database upgrade blocked by another tab"));
        });
    }
    return dbPromise;
}

function runRequest<T>(request: IDBRequest<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
    });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
    return new Promise<void>((resolve, reject) => {
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
        transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
    });
}

export async function idbGet<T>(store: StoreNameValue, key: IDBValidKey): Promise<T | undefined> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readonly");
    const result = await runRequest<T | undefined>(transaction.objectStore(store).get(key) as IDBRequest<T | undefined>);
    await transactionDone(transaction);
    return result;
}

export async function idbGetAll<T>(store: StoreNameValue): Promise<T[]> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readonly");
    const result = await runRequest<T[]>(transaction.objectStore(store).getAll() as IDBRequest<T[]>);
    await transactionDone(transaction);
    return result;
}

export async function idbCount(store: StoreNameValue): Promise<number> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readonly");
    const result = await runRequest<number>(transaction.objectStore(store).count());
    await transactionDone(transaction);
    return result;
}

export async function idbPut(store: StoreNameValue, value: unknown): Promise<void> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readwrite");
    transaction.objectStore(store).put(value);
    await transactionDone(transaction);
}

export async function idbPutMany(store: StoreNameValue, values: unknown[]): Promise<void> {
    if (!values.length) return;
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readwrite");
    const objectStore = transaction.objectStore(store);
    for (const value of values) objectStore.put(value);
    await transactionDone(transaction);
}

export async function idbDelete(store: StoreNameValue, key: IDBValidKey): Promise<void> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readwrite");
    transaction.objectStore(store).delete(key);
    await transactionDone(transaction);
}

export async function idbDeleteMany(store: StoreNameValue, keys: IDBValidKey[]): Promise<void> {
    if (!keys.length) return;
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readwrite");
    const objectStore = transaction.objectStore(store);
    for (const key of keys) objectStore.delete(key);
    await transactionDone(transaction);
}

export async function idbClear(store: StoreNameValue): Promise<void> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readwrite");
    transaction.objectStore(store).clear();
    await transactionDone(transaction);
}

/** Iterate a store with a cursor without materialising every value at once. */
export async function idbIterate<T>(store: StoreNameValue, visit: (value: T, key: IDBValidKey) => void): Promise<void> {
    const database = await openStorageDb();
    const transaction = database.transaction(store, "readonly");
    const request = transaction.objectStore(store).openCursor();
    await new Promise<void>((resolve, reject) => {
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) {
                resolve();
                return;
            }
            visit(cursor.value as T, cursor.primaryKey);
            cursor.continue();
        };
        request.onerror = () => reject(request.error || new Error("IndexedDB cursor failed"));
    });
    await transactionDone(transaction);
}
