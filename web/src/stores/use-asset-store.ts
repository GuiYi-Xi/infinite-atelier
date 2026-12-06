import { create } from "zustand";

import { nanoid } from "nanoid";
import { clearAssetRecords, deleteAssetRecord, loadAssetRecords, putAssetRecord, putAssetRecords } from "@/storage/asset-repo";
import { collectStoredBlobKeys } from "@/storage/blob-store";
import { stripAssetUrls } from "@/storage/normalize";
import { collectProjectBlobKeys } from "@/storage/project-repo";
import { collectOrphanStorage, collectThumbnailKeys } from "@/storage/thumbs";
import type { AssetRecord } from "@/storage/schema";
import { useGenerationHistoryStore } from "@/stores/canvas/use-generation-history-store";
import { hydrateCanvasStore } from "@/stores/canvas/use-canvas-store";

export type AssetKind = "text" | "image" | "video";
export type TextAsset = AssetBase<"text"> & { data: { content: string } };
export type ImageAsset = AssetBase<"image"> & { data: { dataUrl: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string } };
export type VideoAsset = AssetBase<"video"> & { data: { url: string; storageKey?: string; width: number; height: number; bytes: number; mimeType: string } };

export type Asset = TextAsset | ImageAsset | VideoAsset;

type AssetBase<T extends AssetKind> = {
    id: string;
    kind: T;
    title: string;
    coverUrl: string;
    tags: string[];
    source?: string;
    note?: string;
    createdAt: string;
    updatedAt: string;
    metadata?: Record<string, unknown>;
};

type AssetStore = {
    hydrated: boolean;
    assets: Asset[];
    addAsset: (asset: Omit<Asset, "id" | "createdAt" | "updatedAt">) => string;
    updateAsset: (id: string, patch: Partial<Omit<Asset, "id" | "createdAt">>) => void;
    removeAsset: (id: string) => void;
    replaceAssets: (assets: Asset[]) => void;
    cleanupImages: (extra?: unknown) => void;
};

export const useAssetStore = create<AssetStore>()((set, get) => ({
    hydrated: false,
    assets: [],
    addAsset: (asset) => {
        const now = new Date().toISOString();
        const id = nanoid();
        const record = stripAssetUrls({ ...asset, id, createdAt: now, updatedAt: now } as Asset);
        set((state) => ({ assets: [record, ...state.assets] }));
        void putAssetRecord(toRecord(record));
        return id;
    },
    updateAsset: (id, patch) => {
        let updated: Asset | undefined;
        set((state) => ({
            assets: state.assets.map((asset) => {
                if (asset.id !== id) return asset;
                updated = stripAssetUrls({ ...asset, ...patch, updatedAt: new Date().toISOString() } as Asset);
                return updated;
            }),
        }));
        if (updated) void putAssetRecord(toRecord(updated));
    },
    removeAsset: (id) => {
        set((state) => ({ assets: state.assets.filter((asset) => asset.id !== id) }));
        void deleteAssetRecord(id);
        get().cleanupImages();
    },
    replaceAssets: (assets) => {
        const records = assets.map((asset) => toRecord(stripAssetUrls(asset)));
        set({ assets: records.map(toAsset) });
        void (async () => {
            // Restoring a backup replaces the library, so stale records must not survive the import.
            await clearAssetRecords();
            await putAssetRecords(records);
        })();
    },
    cleanupImages: (extra) => {
        window.setTimeout(() => {
            void garbageCollect(get().assets, extra);
        }, 0);
    },
}));

/**
 * Deletes blobs and thumbnails that are not referenced by any project document, asset record,
 * generation history entry, or explicit extra payload. The in-memory asset list is used because
 * it is already up to date after a removal, while project documents are authoritative on disk.
 */
async function garbageCollect(assets: Asset[], extra: unknown) {
    try {
        const projectKeys = await collectProjectBlobKeys();
        const used = new Set<string>(projectKeys);
        for (const key of collectStorageKeys(assets)) used.add(key);
        for (const key of collectStorageKeys(extra)) used.add(key);
        for (const record of useGenerationHistoryStore.getState().records) {
            for (const image of record.images || []) if (image.storageKey) used.add(image.storageKey);
        }
        const [blobKeys, thumbKeys] = await Promise.all([collectStoredBlobKeys(), collectThumbnailKeys()]);
        await collectOrphanStorage({ blobs: blobKeys, thumbs: thumbKeys }, used);
    } catch (error) {
        console.warn("[storage] asset cleanup failed", error);
    }
}

function toRecord(asset: Asset): AssetRecord {
    return {
        id: asset.id,
        kind: asset.kind,
        title: asset.title,
        coverUrl: asset.coverUrl,
        tags: asset.tags,
        source: asset.source,
        note: asset.note,
        createdAt: asset.createdAt,
        updatedAt: asset.updatedAt,
        metadata: asset.metadata,
        data: asset.data as unknown as Record<string, unknown>,
    };
}

function toAsset(record: AssetRecord): Asset {
    return { ...record, kind: record.kind as AssetKind } as unknown as Asset;
}

export function collectStorageKeys(value: unknown, keys = new Set<string>()): Set<string> {
    if (!value || typeof value !== "object") return keys;
    if ("storageKey" in value && typeof (value as { storageKey?: unknown }).storageKey === "string") keys.add((value as { storageKey: string }).storageKey);
    for (const item of Object.values(value)) {
        if (Array.isArray(item)) item.forEach((child) => collectStorageKeys(child, keys));
        else collectStorageKeys(item, keys);
    }
    return keys;
}

let hydrationStarted = false;

export async function hydrateAssetStore(): Promise<void> {
    if (hydrationStarted) return;
    hydrationStarted = true;
    try {
        // The canvas store runs the one-time legacy migration; wait for it before reading assets.
        await hydrateCanvasStore();
        const records = await loadAssetRecords();
        useAssetStore.setState({ assets: records.map(toAsset), hydrated: true });
    } catch (error) {
        console.warn("[storage] asset store hydration failed", error);
        useAssetStore.setState({ hydrated: true });
    }
}

void hydrateAssetStore();
