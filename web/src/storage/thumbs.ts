import { StoreName, idbDelete, idbDeleteMany, idbGet, idbIterate, idbPut } from "@/storage/idb";
import { createCachedObjectUrl, deleteBlobs, getBlob, revokeObjectUrl } from "@/storage/blob-store";
import type { ThumbRecord } from "@/storage/schema";

export const THUMB_SIZE = {
    grid: 256,
    mid: 640,
    preview: 1280,
} as const;

// Below this many device pixels a node is a colour block on screen anyway, so it is not worth
// decoding any bitmap for it at all.
const MIN_DECODED_PX = 24;

/**
 * Picks the smallest thumbnail tier that still covers the on-screen pixel size of a node.
 *
 * Decoded bitmaps are always width x height x 4 bytes regardless of how small CSS paints them,
 * so a 1280px tier costs ~9.8 MB per node while the 256px tier costs ~0.4 MB. Returning 0 tells
 * the caller to paint a placeholder instead of mounting an <img>.
 */
export function thumbSizeForDisplay(displayPx: number): number {
    if (!Number.isFinite(displayPx) || displayPx < MIN_DECODED_PX) return 0;
    if (displayPx <= THUMB_SIZE.grid) return THUMB_SIZE.grid;
    if (displayPx <= THUMB_SIZE.mid) return THUMB_SIZE.mid;
    return THUMB_SIZE.preview;
}

/** Device pixels a node actually paints, clamped because beyond 2x the extra pixels are invisible. */
export function displayPixelsFor(scale: number, cssWidth: number) {
    const dpr = typeof window === "undefined" ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    return Math.max(1, cssWidth * scale) * dpr;
}

export function thumbKeyFor(storageKey: string, size: number) {
    return "thumb:" + storageKey + "@" + size;
}

/**
 * Generates the grid (256px) and preview (1280px) WebP thumbnails for an image. Runs in the
 * background after ingest; failures are non-fatal because callers fall back to the full blob.
 */
export async function ensureThumbnails(storageKey: string, blob?: Blob | null): Promise<void> {
    if (!storageKey) return;
    const source = blob ?? (await getBlob(storageKey));
    if (!source || !source.type.startsWith("image/")) return;
    await Promise.all([ensureThumbnail(storageKey, THUMB_SIZE.grid, source), ensureThumbnail(storageKey, THUMB_SIZE.preview, source)]);
}

export async function ensureThumbnail(storageKey: string, size: number, blob?: Blob | null): Promise<void> {
    const key = thumbKeyFor(storageKey, size);
    if (await idbGet<ThumbRecord>(StoreName.Thumbs, key)) return;
    const source = blob ?? (await getBlob(storageKey));
    if (!source || !source.type.startsWith("image/")) return;
    const rendered = await renderThumbnail(source, size);
    if (!rendered) return;
    const record: ThumbRecord = {
        key,
        blob: rendered.blob,
        mimeType: rendered.blob.type || "image/webp",
        bytes: rendered.blob.size,
        width: rendered.width,
        height: rendered.height,
        createdAt: new Date().toISOString(),
    };
    await idbPut(StoreName.Thumbs, record);
}

/** Resolves a cached thumbnail URL, generating it on demand for legacy blobs that lack one. */
export async function resolveThumbUrl(storageKey: string | undefined, size: number): Promise<string | undefined> {
    if (!storageKey) return undefined;
    const key = thumbKeyFor(storageKey, size);
    const record = await idbGet<ThumbRecord>(StoreName.Thumbs, key);
    if (record?.blob) return createCachedObjectUrl(key, record.blob);
    await ensureThumbnail(storageKey, size);
    const generated = await idbGet<ThumbRecord>(StoreName.Thumbs, key);
    return generated?.blob ? createCachedObjectUrl(key, generated.blob) : undefined;
}

export async function hasThumbnail(storageKey: string, size: number): Promise<boolean> {
    return Boolean(await idbGet<ThumbRecord>(StoreName.Thumbs, thumbKeyFor(storageKey, size)));
}

export async function deleteThumbsForBlobKeys(keys: Iterable<string>): Promise<void> {
    const targets: string[] = [];
    for (const storageKey of new Set(keys)) {
        for (const size of Object.values(THUMB_SIZE)) {
            const key = thumbKeyFor(storageKey, size);
            revokeObjectUrl(key);
            targets.push(key);
        }
    }
    await idbDeleteMany(StoreName.Thumbs, targets);
}

export async function collectThumbnailKeys(): Promise<Set<string>> {
    const keys = new Set<string>();
    await idbIterate<ThumbRecord>(StoreName.Thumbs, (value) => keys.add(value.key));
    return keys;
}

export async function deleteThumbnailKeys(keys: Iterable<string>): Promise<void> {
    await idbDeleteMany(StoreName.Thumbs, Array.from(keys));
}

/** Deep GC: remove blobs and thumbnails that no project, asset, or history record references. */
export async function collectOrphanStorage(key: { blobs: Set<string>; thumbs: Set<string> }, used: Set<string>): Promise<{ blobs: number; thumbs: number }> {
    const orphanBlobs = Array.from(key.blobs).filter((item) => !used.has(item));
    const orphanThumbGroups = new Set<string>();
    for (const item of key.thumbs) {
        const storageKey = item.replace(/^thumb:/, "").split("@")[0];
        if (!used.has(storageKey)) orphanThumbGroups.add(storageKey);
    }
    await deleteBlobs(orphanBlobs);
    await deleteThumbsForBlobKeys(orphanThumbGroups);
    return { blobs: orphanBlobs.length, thumbs: orphanThumbGroups.size };
}

async function renderThumbnail(source: Blob, maxSize: number): Promise<{ blob: Blob; width: number; height: number } | null> {
    if (typeof createImageBitmap === "undefined") return null;
    let bitmap: ImageBitmap | null = null;
    try {
        bitmap = await createImageBitmap(source);
        const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));
        if (typeof OffscreenCanvas !== "undefined") {
            const canvas = new OffscreenCanvas(width, height);
            const context = canvas.getContext("2d");
            if (!context) return null;
            context.drawImage(bitmap, 0, 0, width, height);
            const blob = await canvas.convertToBlob({ type: "image/webp", quality: 0.82 });
            return { blob, width, height };
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        if (!context) return null;
        context.drawImage(bitmap, 0, 0, width, height);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", 0.82));
        return blob ? { blob, width, height } : null;
    } catch {
        return null;
    } finally {
        bitmap?.close?.();
    }
}
