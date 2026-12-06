import { createCachedObjectUrl, deleteBlobs, getBlob, getBlobUrl, isBlobStorageKey, putBlob, putBlobAt, revokeObjectUrl } from "@/storage/blob-store";
import { deleteThumbsForBlobKeys } from "@/storage/thumbs";

export type UploadedFile = { url: string; storageKey: string; bytes: number; mimeType: string; width?: number; height?: number; durationMs?: number };

/** Stores a media file (video/audio/other) as a content-addressed blob. */
export async function uploadMediaFile(input: string | Blob, prefix = "file"): Promise<UploadedFile> {
    const blob = typeof input === "string" ? await (await fetch(input)).blob() : input;
    const stored = await putBlob(blob);
    const url = createCachedObjectUrl(stored.key, blob);
    const meta = blob.type.startsWith("video/") ? await readVideoMeta(url) : blob.type.startsWith("audio/") ? await readAudioMeta(url) : {};
    return { url, storageKey: stored.key, bytes: blob.size, mimeType: blob.type || "application/octet-stream", ...meta };
}

export async function resolveMediaUrl(storageKey?: string, fallback = "") {
    const url = await getBlobUrl(storageKey);
    return url || fallback;
}

export async function getMediaBlob(storageKey: string) {
    return getBlob(storageKey);
}

export async function setMediaBlob(storageKey: string, blob: Blob) {
    await putBlobAt(storageKey, blob);
    return createCachedObjectUrl(storageKey, blob);
}

export async function deleteStoredMedia(keys: Iterable<string>) {
    const list = Array.from(new Set(keys));
    for (const key of list) revokeObjectUrl(key);
    await Promise.all([deleteBlobs(list), deleteThumbsForBlobKeys(list)]);
}

export function collectMediaStorageKeys(value: unknown, keys = new Set<string>()) {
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

function readVideoMeta(url: string) {
    return new Promise<{ width: number; height: number; durationMs?: number }>((resolve) => {
        const video = document.createElement("video");
        const done = () => resolve({ width: video.videoWidth || 1280, height: video.videoHeight || 720, durationMs: Number.isFinite(video.duration) ? Math.round(video.duration * 1000) : undefined });
        video.onloadedmetadata = done;
        video.onerror = done;
        video.src = url;
    });
}

function readAudioMeta(url: string) {
    return new Promise<{ durationMs?: number }>((resolve) => {
        const audio = document.createElement("audio");
        const done = () => resolve({ durationMs: Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : undefined });
        audio.onloadedmetadata = done;
        audio.onerror = done;
        audio.src = url;
    });
}
