import type { ProjectDocState } from "@/storage/schema";

/**
 * Removes volatile URLs (blob: object URLs and inline data: payloads) from a project state
 * before it is persisted. Stored documents then contain only stable blob keys, which keeps the
 * JSON small and makes hydration deterministic. Any node without a storageKey is left untouched
 * so text nodes and legacy inline data keep working.
 */
export function stripVolatileUrls(state: ProjectDocState): ProjectDocState {
    return {
        ...state,
        nodes: state.nodes.map(stripNode),
        chatSessions: state.chatSessions.map((session) => ({
            ...session,
            messages: (session.messages || []).map((message) => ({
                ...message,
                references: message.references?.map((reference) => (reference.storageKey ? { ...reference, dataUrl: "" } : reference)),
            })),
        })),
    };
}

function stripNode(node: ProjectDocState["nodes"][number]) {
    const metadata = node.metadata;
    if (!metadata) return node;
    const images = metadata.images?.map((image) => (image.storageKey ? { ...image, content: "" } : image));
    if (!metadata.storageKey) return images ? { ...node, metadata: { ...metadata, images } } : node;
    return { ...node, metadata: { ...metadata, content: "", images } };
}

/** Same normalisation for an asset record: drop blob:/data: URLs that are re-resolved on load. */
export function stripAssetUrls<T extends { coverUrl?: string; data?: Record<string, unknown> }>(asset: T): T {
    const data = asset.data ? { ...asset.data } : asset.data;
    if (data && typeof data.storageKey === "string" && data.storageKey) {
        if ("dataUrl" in data) data.dataUrl = "";
        if ("url" in data) data.url = "";
    }
    let coverUrl = asset.coverUrl;
    if (coverUrl && (coverUrl.startsWith("blob:") || (coverUrl.startsWith("data:") && typeof data?.storageKey === "string" && data.storageKey))) coverUrl = "";
    return { ...asset, coverUrl, data };
}
