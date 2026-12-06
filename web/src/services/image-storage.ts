import i18n from "@/i18n";
import { readImageMeta } from "@/lib/image-utils";
import { proxyApiUrl } from "@/lib/api-proxy";
import { createCachedObjectUrl, deleteBlobs, getBlob, getBlobUrl, isBlobStorageKey, putBlob, putBlobAt, revokeObjectUrl } from "@/storage/blob-store";
import { deleteThumbsForBlobKeys, ensureThumbnails } from "@/storage/thumbs";

export type UploadedImage = {
    url: string;
    storageKey: string;
    width: number;
    height: number;
    bytes: number;
    mimeType: string;
};

/**
 * Stores an image as a content-addressed blob, returns a stable object URL and schedules
 * thumbnail generation. Uploading the same bytes twice reuses the same key and blob.
 */
export async function uploadImage(input: string | Blob): Promise<UploadedImage> {
    const blob = typeof input === "string" ? await fetchImageBlob(input) : input;
    const stored = await putBlob(blob);
    const url = createCachedObjectUrl(stored.key, blob);
    void ensureThumbnails(stored.key, blob);
    const meta = await readImageMeta(url);
    return { url, storageKey: stored.key, width: meta.width, height: meta.height, bytes: blob.size, mimeType: blob.type || meta.mimeType };
}

/**
 * Reads an image source (data URL, object URL or remote URL) into a Blob.
 *
 * A data URL whose payload is not actually an image, and a remote image served without CORS
 * headers, both reject with an opaque "Failed to fetch". That text would otherwise reach the
 * canvas verbatim and be indistinguishable from an unreachable server, so the failure is named
 * here, where the cause is still known.
 */
async function fetchImageBlob(source: string): Promise<Blob> {
    let response: Response;
    try {
        response = await fetch(proxyRemoteMediaUrl(source));
    } catch {
        throw new Error(i18n.t("common.imageFetchFailed"));
    }
    if (!response.ok) throw new Error(i18n.t("common.imageFetchFailed"));
    const blob = await response.blob();
    // An empty body would still be stored and then render as a permanently broken node.
    if (!blob.size) throw new Error(i18n.t("common.imageFetchFailed"));
    return blob;
}

export async function resolveImageUrl(storageKey?: string, fallback = "") {
    const url = await getBlobUrl(storageKey);
    return url || fallback;
}

export async function getImageBlob(storageKey: string) {
    return getBlob(storageKey);
}

export async function setImageBlob(storageKey: string, blob: Blob) {
    await putBlobAt(storageKey, blob);
    return createCachedObjectUrl(storageKey, blob);
}

export async function imageToDataUrl(image: { url?: string; dataUrl?: string; storageKey?: string }) {
    const url = image.dataUrl || (await resolveImageUrl(image.storageKey, image.url || ""));
    if (!url || url.startsWith("data:")) return url;
    return blobToDataUrl(await (await fetch(proxyRemoteMediaUrl(url))).blob());
}

export async function deleteStoredImages(keys: Iterable<string>) {
    const list = Array.from(new Set(keys));
    for (const key of list) revokeObjectUrl(key);
    await Promise.all([deleteBlobs(list), deleteThumbsForBlobKeys(list)]);
}

export function collectImageStorageKeys(value: unknown, keys = new Set<string>()) {
    return collectBlobKeys(value, keys);
}

function collectBlobKeys(value: unknown, keys: Set<string>) {
    if (!value || typeof value !== "object") return keys;
    if ("storageKey" in value && isBlobStorageKey((value as { storageKey?: string }).storageKey)) keys.add((value as { storageKey: string }).storageKey);
    for (const item of Object.values(value)) {
        if (Array.isArray(item)) item.forEach((child) => collectBlobKeys(child, keys));
        else collectBlobKeys(item, keys);
    }
    return keys;
}

function blobToDataUrl(blob: Blob) {
    return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error(i18n.t("common.imageReadFailed")));
        reader.readAsDataURL(blob);
    });
}

function proxyRemoteMediaUrl(url: string) {
    try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? proxyApiUrl(url) : url;
    } catch {
        return url;
    }
}
