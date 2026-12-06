import { useEffect, useRef, useState } from "react";

import { resolveImageUrl } from "@/services/image-storage";
import { resolveMediaUrl } from "@/services/file-storage";
import { THUMB_SIZE, resolveThumbUrl } from "@/storage/thumbs";
import type { Asset } from "@/stores/use-asset-store";

// One shared IntersectionObserver for the whole canvas instead of one per node. Nodes far
// outside the viewport never mount an <img>, so their bitmaps are never decoded.
const visibilityListeners = new Map<Element, (visible: boolean) => void>();
let sharedObserver: IntersectionObserver | null = null;

function getObserver(): IntersectionObserver | null {
    if (sharedObserver) return sharedObserver;
    if (typeof IntersectionObserver === "undefined") return null;
    sharedObserver = new IntersectionObserver(
        (entries) => {
            for (const entry of entries) visibilityListeners.get(entry.target)?.(entry.isIntersecting);
        },
        { rootMargin: "800px 800px", threshold: 0.01 },
    );
    return sharedObserver;
}

/** Tracks whether an element is near the viewport. Defaults to visible when IO is unavailable. */
export function useInView<T extends Element>() {
    const ref = useRef<T | null>(null);
    const [visible, setVisible] = useState(false);

    useEffect(() => {
        const element = ref.current;
        if (!element) return;
        const observer = getObserver();
        if (!observer) {
            setVisible(true);
            return;
        }
        visibilityListeners.set(element, setVisible);
        observer.observe(element);
        return () => {
            visibilityListeners.delete(element);
            observer.unobserve(element);
        };
    }, []);

    return [ref, visible] as const;
}

/**
 * Resolves the best available source for an image: the preview thumbnail when it exists,
 * otherwise the full-size blob URL. Returns whether the source is a scaled thumbnail so
 * callers can avoid overwriting the node's original pixel dimensions.
 *
 * `size` should come from `thumbSizeForDisplay`; `enabled` lets callers skip the IndexedDB
 * lookup entirely for nodes that are off-screen or too small to paint.
 */
export function useImageSource(storageKey?: string, fallback = "", size: number = THUMB_SIZE.preview, enabled = true) {
    const [state, setState] = useState(() => ({ src: fallback, isThumb: false }));

    useEffect(() => {
        let cancelled = false;
        if (!enabled || !storageKey || !fallback) {
            setState({ src: fallback, isThumb: false });
            return;
        }
        void (async () => {
            const thumb = await resolveThumbUrl(storageKey, size);
            if (cancelled) return;
            if (thumb) {
                setState({ src: thumb, isThumb: true });
                return;
            }
            const full = await resolveImageUrl(storageKey, fallback);
            if (!cancelled) setState({ src: full || fallback, isThumb: false });
        })();
        return () => {
            cancelled = true;
        };
    }, [storageKey, fallback, size, enabled]);

    return state;
}

/** Resolves a lazy preview URL for an asset card without hydrating every asset at startup. */
export function useAssetPreview(asset: Asset, size: number = THUMB_SIZE.grid) {
    const [url, setUrl] = useState(() => asset.coverUrl || "");

    useEffect(() => {
        let cancelled = false;
        void (async () => {
            if (asset.coverUrl) {
                setUrl(asset.coverUrl);
                return;
            }
            if (asset.kind === "image") {
                if (asset.data.storageKey) {
                    const thumb = await resolveThumbUrl(asset.data.storageKey, size);
                    const resolved = thumb || (await resolveImageUrl(asset.data.storageKey, asset.data.dataUrl || ""));
                    if (!cancelled) setUrl(resolved);
                    return;
                }
                if (!cancelled) setUrl(asset.data.dataUrl || "");
                return;
            }
            if (asset.kind === "video") {
                if (asset.data.storageKey) {
                    const resolved = await resolveMediaUrl(asset.data.storageKey, asset.data.url || "");
                    if (!cancelled) setUrl(resolved);
                    return;
                }
                if (!cancelled) setUrl(asset.data.url || "");
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [asset, size]);

    return url;
}
