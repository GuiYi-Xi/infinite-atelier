import { StoreName, idbGet, idbPut } from "@/storage/idb";
import type { MetaRecord } from "@/storage/schema";

export async function readMeta<T = unknown>(key: string): Promise<T | undefined> {
    const record = await idbGet<MetaRecord>(StoreName.Meta, key);
    return record?.value as T | undefined;
}

export async function writeMeta(key: string, value: unknown): Promise<void> {
    await idbPut(StoreName.Meta, { key, value, updatedAt: new Date().toISOString() } satisfies MetaRecord);
}
