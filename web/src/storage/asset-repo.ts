import { StoreName, idbClear, idbDelete, idbGetAll, idbPut, idbPutMany } from "@/storage/idb";
import type { AssetRecord } from "@/storage/schema";

export async function loadAssetRecords(): Promise<AssetRecord[]> {
    const records = await idbGetAll<AssetRecord>(StoreName.Assets);
    return records.sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
}

export async function putAssetRecord(record: AssetRecord): Promise<void> {
    await idbPut(StoreName.Assets, record);
}

export async function putAssetRecords(records: AssetRecord[]): Promise<void> {
    await idbPutMany(StoreName.Assets, records);
}

export async function clearAssetRecords(): Promise<void> {
    await idbClear(StoreName.Assets);
}

export async function deleteAssetRecord(id: string): Promise<void> {
    await idbDelete(StoreName.Assets, id);
}

export async function collectAssetBlobKeys(): Promise<Set<string>> {
    const records = await loadAssetRecords();
    const keys = new Set<string>();
    for (const record of records) collectKeys(record, keys);
    return keys;
}

function collectKeys(value: unknown, keys: Set<string>) {
    if (!value || typeof value !== "object") return;
    if ("storageKey" in value && typeof (value as { storageKey?: unknown }).storageKey === "string") keys.add((value as { storageKey: string }).storageKey);
    for (const item of Object.values(value)) {
        if (Array.isArray(item)) item.forEach((child) => collectKeys(child, keys));
        else collectKeys(item, keys);
    }
}
