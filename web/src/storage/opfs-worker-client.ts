// Promise-based bridge to the OPFS worker. Every call rejects when the worker or the
// synchronous access handle API is unavailable, so blob-store can fall back to IndexedDB.
type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };

let worker: Worker | null = null;
let nextId = 1;
const pending = new Map<number, Pending>();

function ensureWorker(): Worker | null {
    if (worker) return worker;
    if (typeof Worker === "undefined" || typeof navigator === "undefined" || !navigator.storage?.getDirectory) return null;
    try {
        const instance = new Worker(new URL("./opfs-worker.ts", import.meta.url), { type: "module" });
        instance.onmessage = (event: MessageEvent) => {
            const data = event.data as { id: number; ok: boolean; buffer?: ArrayBuffer; keys?: string[]; error?: string };
            const entry = pending.get(data.id);
            if (!entry) return;
            pending.delete(data.id);
            if (data.ok) entry.resolve(data);
            else entry.reject(new Error(data.error || "opfs worker failed"));
        };
        instance.onerror = () => {
            for (const entry of pending.values()) entry.reject(new Error("opfs worker crashed"));
            pending.clear();
            instance.terminate();
            worker = null;
        };
        worker = instance;
        return worker;
    } catch {
        return null;
    }
}

function request<T>(payload: Record<string, unknown>, transfer?: Transferable[]): Promise<T> {
    const instance = ensureWorker();
    if (!instance) return Promise.reject(new Error("opfs worker unavailable"));
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
        pending.set(id, { resolve: resolve as (value: unknown) => void, reject });
        instance.postMessage({ id, ...payload }, transfer || []);
    });
}

export const opfsWorker = {
    put(key: string, blob: Blob): Promise<void> {
        return request<{ ok: true }>({ type: "put", key, blob }).then(() => undefined);
    },
    async get(key: string, mimeType?: string): Promise<Blob> {
        const data = await request<{ buffer: ArrayBuffer }>({ type: "get", key });
        return new Blob([data.buffer], { type: mimeType || "application/octet-stream" });
    },
    delete(key: string): Promise<void> {
        return request<{ ok: true }>({ type: "delete", key }).then(() => undefined);
    },
    list(): Promise<string[]> {
        return request<{ keys: string[] }>({ type: "list" }).then((data) => data.keys || []);
    },
};
