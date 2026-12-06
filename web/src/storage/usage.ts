import localforage from "localforage";

import { StoreName, idbIterate, openStorageDb } from "@/storage/idb";
import type { StoreNameValue } from "@/storage/idb";
import type { BlobRecord, ProjectDoc, ProjectIndexEntry, ThumbRecord } from "@/storage/schema";

export type StoreUsage = { name: string; records: number; bytes: number };

export type StorageUsageReport = {
    usage: number;
    quota: number;
    persisted: boolean;
    stores: StoreUsage[];
};

const LEGACY_IMAGE_STORE = localforage.createInstance({ name: "infinite-canvas", storeName: "image_files" });
const LEGACY_MEDIA_STORE = localforage.createInstance({ name: "infinite-canvas", storeName: "media_files" });

/** Ask the browser to keep this origin's data even under disk pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
    try {
        if (!navigator.storage?.persist) return false;
        if (await navigator.storage.persisted?.()) return true;
        return await navigator.storage.persist();
    } catch {
        return false;
    }
}

export async function isStoragePersisted(): Promise<boolean> {
    try {
        return Boolean(await navigator.storage?.persisted?.());
    } catch {
        return false;
    }
}

export async function readStorageUsage(): Promise<StorageUsageReport> {
    const [estimate, persisted, stores] = await Promise.all([safeEstimate(), isStoragePersisted(), readStoreUsages()]);
    return { usage: estimate.usage, quota: estimate.quota, persisted, stores };
}

async function safeEstimate(): Promise<{ usage: number; quota: number }> {
    try {
        const estimate = await navigator.storage?.estimate?.();
        return { usage: estimate?.usage || 0, quota: estimate?.quota || 0 };
    } catch {
        return { usage: 0, quota: 0 };
    }
}

async function readStoreUsages(): Promise<StoreUsage[]> {
    const usages: StoreUsage[] = [];
    const stores: Array<[string, StoreNameValue, (value: unknown) => number]> = [
        ["工程索引", StoreName.ProjectIndex, (value) => jsonBytes(value)],
        ["工程文档", StoreName.ProjectDocs, (value) => jsonBytes(value)],
        ["视口", StoreName.ProjectViewports, (value) => jsonBytes(value)],
        ["素材", StoreName.Assets, (value) => jsonBytes(value)],
        ["媒体(IndexedDB + OPFS)", StoreName.Blobs, (value) => blobBytes((value as BlobRecord).blob) || (value as BlobRecord).bytes || 0],
        ["缩略图", StoreName.Thumbs, (value) => blobBytes((value as ThumbRecord).blob)],
    ];
    for (const [label, store, measure] of stores) {
        let records = 0;
        let bytes = 0;
        try {
            await idbIterate(store, (value) => {
                records += 1;
                bytes += measure(value);
            });
        } catch {
            continue;
        }
        usages.push({ name: label, records, bytes });
    }
    const legacy = await legacyUsage();
    usages.push(legacy);
    return usages.sort((left, right) => right.bytes - left.bytes);
}

async function legacyUsage(): Promise<StoreUsage> {
    let records = 0;
    let bytes = 0;
    try {
        await LEGACY_IMAGE_STORE.iterate((value: unknown) => {
            records += 1;
            bytes += blobBytes(value as Blob);
        });
        await LEGACY_MEDIA_STORE.iterate((value: unknown) => {
            records += 1;
            bytes += blobBytes(value as Blob);
        });
    } catch {
        // Legacy stores may not exist.
    }
    return { name: "旧版媒体(待迁移)", records, bytes };
}

function blobBytes(value: Blob | undefined) {
    if (!value) return 0;
    if (typeof Blob !== "undefined" && value instanceof Blob) return value.size;
    return jsonBytes(value);
}

function jsonBytes(value: unknown) {
    try {
        return new TextEncoder().encode(JSON.stringify(value)).byteLength;
    } catch {
        return 0;
    }
}

export type { ProjectDoc, ProjectIndexEntry };

/** Ensures the database exists so the usage panel does not report an empty first run. */
export async function warmStorage(): Promise<void> {
    await openStorageDb();
}
