import localforage from "localforage";
import { nanoid } from "nanoid";

import { StoreName, idbDelete, idbGet, idbIterate, idbPut } from "@/storage/idb";
import { opfsWorker } from "@/storage/opfs-worker-client";
import type { BlobRecord } from "@/storage/schema";

// Blobs above this size go to the Origin Private File System so large media never bloats the
// IndexedDB database (which Chrome stores inside the browser profile).
const OPFS_THRESHOLD = 2 * 1024 * 1024;
// Content addressing reads the whole blob to hash it; very large files fall back to random keys.
const CONTENT_ADDRESS_LIMIT = 64 * 1024 * 1024;

const LEGACY_IMAGE_STORE = localforage.createInstance({ name: "infinite-canvas", storeName: "image_files" });
const LEGACY_MEDIA_STORE = localforage.createInstance({ name: "infinite-canvas", storeName: "media_files" });

const objectUrls = new Map<string, string>();

/** Managed content-addressed keys use the "cas:" prefix so they can never be confused with a browser blob: URL. */
export function isManagedBlobKey(key: string) {
    return key.startsWith("cas:");
}

/** True for any key that resolves through the blob store (new cas: keys and legacy image:/video: keys). */
export function isBlobStorageKey(key: string | undefined): key is string {
    if (!key) return false;
    if (isManagedBlobKey(key)) return true;
    // data:, blob:, http(s): and managed cas: keys are never treated as legacy storage keys.
    const match = /^([a-z0-9_-]+):/i.exec(key);
    if (!match) return false;
    return !["http", "https", "data", "blob", "cas"].includes(match[1].toLowerCase());
}

/** Stores a blob under a content-addressed key, skipping the write when the bytes already exist. */
export async function putBlob(blob: Blob): Promise<{ key: string; bytes: number; mimeType: string }> {
    const key = await contentKey(blob);
    if (!(await hasBlob(key))) await writeBlob(key, blob);
    return { key, bytes: blob.size, mimeType: blob.type || "application/octet-stream" };
}

/** Stores a blob under an explicit key. Used by backup restore and legacy migration. */
export async function putBlobAt(key: string, blob: Blob): Promise<string> {
    await writeBlob(key, blob);
    return key;
}

export async function getBlob(key?: string): Promise<Blob | null> {
    if (!key) return null;
    if (isManagedBlobKey(key)) {
        const record = await idbGet<BlobRecord>(StoreName.Blobs, key);
        const fromOpfs = await readOpfsBlob(key, record?.mimeType);
        if (fromOpfs) return fromOpfs;
        return record?.blob ?? null;
    }
    const legacy = legacyStore(key);
    return (await legacy.getItem<Blob>(key)) ?? null;
}

export async function hasBlob(key: string): Promise<boolean> {
    if (isManagedBlobKey(key)) {
        const record = await idbGet<BlobRecord>(StoreName.Blobs, key);
        if (record?.blob) return true;
        return Boolean(await readOpfsBlob(key, record?.mimeType));
    }
    return Boolean(await legacyStore(key).getItem(key));
}

export async function deleteBlob(key: string): Promise<void> {
    revokeObjectUrl(key);
    if (isManagedBlobKey(key)) {
        await deleteOpfsBlob(key);
        await idbDelete(StoreName.Blobs, key);
        return;
    }
    await legacyStore(key).removeItem(key);
}

/** Returns a stable object URL for a blob key, cached so repeated renders do not leak URLs. */
export async function getBlobUrl(key?: string): Promise<string> {
    if (!key) return "";
    const cached = objectUrls.get(key);
    if (cached) return cached;
    const blob = await getBlob(key);
    if (!blob) return "";
    return createCachedObjectUrl(key, blob);
}

export function createCachedObjectUrl(cacheKey: string, blob: Blob): string {
    const existing = objectUrls.get(cacheKey);
    if (existing) return existing;
    const url = URL.createObjectURL(blob);
    objectUrls.set(cacheKey, url);
    return url;
}

export function revokeObjectUrl(cacheKey: string) {
    const url = objectUrls.get(cacheKey);
    if (!url) return;
    URL.revokeObjectURL(url);
    objectUrls.delete(cacheKey);
}

/** All managed blob keys (IndexedDB + OPFS) plus keys still held in the legacy stores. */
export async function collectStoredBlobKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    await idbIterate<BlobRecord>(StoreName.Blobs, (value) => keys.add(value.key));
    for (const key of await listOpfsKeys()) keys.add(key);
    for (const key of await LEGACY_IMAGE_STORE.keys()) keys.add(key);
    for (const key of await LEGACY_MEDIA_STORE.keys()) keys.add(key);
    return keys;
}

/** Every stored blob across IndexedDB, OPFS and the legacy stores; used by backup export. */
export async function listAllStoredBlobs(): Promise<{ key: string; blob: Blob }[]> {
    const items: { key: string; blob: Blob }[] = [];
    await idbIterate<BlobRecord>(StoreName.Blobs, (value) => {
        if (value.blob) items.push({ key: value.key, blob: value.blob });
    });
    for (const key of await listOpfsKeys()) {
        const blob = await readOpfsBlob(key);
        if (blob) items.push({ key, blob });
    }
    await LEGACY_IMAGE_STORE.iterate((value: unknown, key: string) => {
        if (value instanceof Blob) items.push({ key, blob: value });
    });
    await LEGACY_MEDIA_STORE.iterate((value: unknown, key: string) => {
        if (value instanceof Blob) items.push({ key, blob: value });
    });
    return items;
}

export async function deleteBlobs(keys: Iterable<string>): Promise<void> {
    await Promise.all(Array.from(new Set(keys)).map((key) => deleteBlob(key)));
}

async function writeBlob(key: string, blob: Blob) {
    const mimeType = blob.type || "application/octet-stream";
    if (shouldUseOpfs(key, blob) && (await writeOpfsBlob(key, blob))) {
        // Bytes live on disk; IndexedDB keeps only the metadata needed for reads and backups.
        await idbPut(StoreName.Blobs, { key, mimeType, bytes: blob.size, createdAt: new Date().toISOString(), external: true } satisfies BlobRecord);
        return;
    }
    const record: BlobRecord = { key, blob, mimeType, bytes: blob.size, createdAt: new Date().toISOString() };
    await idbPut(StoreName.Blobs, record);
}

async function contentKey(blob: Blob): Promise<string> {
    if (blob.size <= CONTENT_ADDRESS_LIMIT && typeof crypto !== "undefined" && crypto.subtle) {
        try {
            const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
            const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
            return "cas:" + hex;
        } catch {
            // Fall through to a random key when SubtleCrypto is unavailable (non-secure context).
        }
    }
    return "cas:" + nanoid();
}

function legacyStore(key: string) {
    return key.startsWith("image:") ? LEGACY_IMAGE_STORE : LEGACY_MEDIA_STORE;
}

function shouldUseOpfs(key: string, blob: Blob) {
    if (!isManagedBlobKey(key)) return false;
    return blob.size >= OPFS_THRESHOLD || blob.type.startsWith("video/") || blob.type.startsWith("audio/");
}

function opfsAvailable() {
    return typeof navigator !== "undefined" && Boolean(navigator.storage?.getDirectory) && typeof FileSystemFileHandle !== "undefined" && "createWritable" in FileSystemFileHandle.prototype;
}

async function opfsDirectory(): Promise<FileSystemDirectoryHandle | null> {
    if (!opfsAvailable()) return null;
    try {
        const root = await navigator.storage.getDirectory();
        return await root.getDirectoryHandle("blobs", { create: true });
    } catch {
        return null;
    }
}

function opfsParts(key: string) {
    const hash = key.slice("cas:".length);
    return { directory: hash.slice(0, 2) || "00", name: hash || nanoid() };
}

async function writeOpfsBlob(key: string, blob: Blob): Promise<boolean> {
    try {
        // Main-thread createWritable is significantly slower for large media, so disk writes
        // only happen in the worker; anything else falls back to IndexedDB.
        await opfsWorker.put(key, blob);
        return true;
    } catch {
        return false;
    }
}

async function readOpfsBlob(key: string, mimeType?: string): Promise<Blob | null> {
    try {
        const blob = await opfsWorker.get(key, mimeType);
        if (blob) return blob;
    } catch {
        // Worker unavailable or file missing; try the main-thread path below.
    }
    if (!opfsAvailable()) return null;
    try {
        const root = await navigator.storage.getDirectory();
        const blobs = await root.getDirectoryHandle("blobs");
        const { directory, name } = opfsParts(key);
        const bucket = await blobs.getDirectoryHandle(directory);
        const handle = await bucket.getFileHandle(name);
        const file = await handle.getFile();
        return mimeType ? new Blob([file], { type: mimeType }) : file;
    } catch {
        return null;
    }
}

async function deleteOpfsBlob(key: string): Promise<void> {
    try {
        await opfsWorker.delete(key);
        return;
    } catch {
        // Fall through to the main-thread removal below.
    }
    if (!opfsAvailable()) return;
    try {
        const root = await navigator.storage.getDirectory();
        const blobs = await root.getDirectoryHandle("blobs");
        const { directory, name } = opfsParts(key);
        const bucket = await blobs.getDirectoryHandle(directory);
        await bucket.removeEntry(name);
    } catch {
        // Missing file is fine.
    }
}

async function listOpfsKeys(): Promise<string[]> {
    try {
        const keys = await opfsWorker.list();
        if (keys.length) return keys;
    } catch {
        // Fall through to the main-thread enumeration below.
    }
    if (!opfsAvailable()) return [];
    const keys: string[] = [];
    try {
        const root = await navigator.storage.getDirectory();
        const blobs = await root.getDirectoryHandle("blobs");
        for await (const entry of blobs as unknown as AsyncIterable<FileSystemHandle>) {
            if (entry.kind !== "directory") continue;
            const bucket = entry as FileSystemDirectoryHandle;
            for await (const file of bucket as unknown as AsyncIterable<FileSystemHandle>) {
                if (file.kind === "file") keys.push("cas:" + file.name);
            }
        }
    } catch {
        // OPFS enumeration is best-effort.
    }
    return keys;
}
