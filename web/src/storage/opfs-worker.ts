// Dedicated worker that owns OPFS writes through synchronous access handles. Main-thread
// FileSystemWritableFileStream is much slower for large files, so the worker is the only path
// allowed to write media to disk; callers fall back to IndexedDB when it is unavailable.

type OpfsRequest =
    | { id: number; type: "put"; key: string; blob: Blob }
    | { id: number; type: "get"; key: string }
    | { id: number; type: "delete"; key: string }
    | { id: number; type: "list" };

type SyncAccessHandle = {
    write(buffer: ArrayBufferView, options?: { at?: number }): number;
    read(buffer: ArrayBufferView, options?: { at?: number }): number;
    truncate(size: number): void;
    flush(): void;
    close(): void;
    getSize(): number;
};

const scope = self as unknown as {
    onmessage: ((event: MessageEvent<OpfsRequest>) => void) | null;
    postMessage: (message: unknown, transfer?: Transferable[]) => void;
};

let rootPromise: Promise<FileSystemDirectoryHandle> | null = null;

function blobsDirectory() {
    if (!rootPromise) {
        rootPromise = navigator.storage.getDirectory().then((root) => root.getDirectoryHandle("blobs", { create: true }));
    }
    return rootPromise;
}

function parts(key: string) {
    const hash = key.slice("cas:".length);
    return { directory: hash.slice(0, 2) || "00", name: hash || "unknown" };
}

function openSyncHandle() {
    return async (file: FileSystemFileHandle) => {
        const handle = file as unknown as { createSyncAccessHandle?: () => Promise<SyncAccessHandle> };
        if (!handle.createSyncAccessHandle) throw new Error("sync access handles unavailable");
        return handle.createSyncAccessHandle();
    };
}

scope.onmessage = (event) => {
    void handle(event.data);
};

async function handle(request: OpfsRequest) {
    try {
        const root = await blobsDirectory();
        if (request.type === "put") {
            const { directory, name } = parts(request.key);
            const bucket = await root.getDirectoryHandle(directory, { create: true });
            const access = await openSyncHandle()(await bucket.getFileHandle(name, { create: true }));
            const bytes = new Uint8Array(await request.blob.arrayBuffer());
            access.truncate(0);
            access.write(bytes);
            access.flush();
            access.close();
            scope.postMessage({ id: request.id, ok: true });
            return;
        }
        if (request.type === "get") {
            const { directory, name } = parts(request.key);
            const bucket = await root.getDirectoryHandle(directory);
            const access = await openSyncHandle()(await bucket.getFileHandle(name));
            const size = access.getSize();
            const bytes = new Uint8Array(size);
            access.read(bytes);
            access.close();
            scope.postMessage({ id: request.id, ok: true, buffer: bytes.buffer }, [bytes.buffer]);
            return;
        }
        if (request.type === "delete") {
            const { directory, name } = parts(request.key);
            const bucket = await root.getDirectoryHandle(directory);
            await bucket.removeEntry(name);
            scope.postMessage({ id: request.id, ok: true });
            return;
        }
        const keys: string[] = [];
        for await (const entry of root as unknown as AsyncIterable<FileSystemHandle>) {
            if (entry.kind !== "directory") continue;
            for await (const file of entry as unknown as AsyncIterable<FileSystemHandle>) {
                if (file.kind === "file") keys.push("cas:" + file.name);
            }
        }
        scope.postMessage({ id: request.id, ok: true, keys });
    } catch (error) {
        scope.postMessage({ id: request.id, ok: false, error: error instanceof Error ? error.message : String(error) });
    }
}
