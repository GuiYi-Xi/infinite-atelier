import localforage from "localforage";

import { putBlob } from "@/storage/blob-store";
import { putAssetRecords } from "@/storage/asset-repo";
import { readMeta, writeMeta } from "@/storage/meta";
import { stripAssetUrls } from "@/storage/normalize";
import { putProjectDoc, putProjectIndexEntries, putProjectViewport } from "@/storage/project-repo";
import { STORAGE_SCHEMA_VERSION, type AssetRecord, type ProjectDoc, type ProjectIndexEntry } from "@/storage/schema";
import type { CanvasBackgroundMode } from "@/lib/canvas-theme";
import type { CanvasAssistantSession, CanvasConnection, CanvasNodeData, ViewportTransform } from "@/types/canvas";

// The previous version kept everything in this localforage instance. It is intentionally left
// untouched after migration so a failed upgrade can always fall back to the original data.
const LEGACY_STATE = localforage.createInstance({ name: "infinite-canvas", storeName: "app_state" });

const LEGACY_KEYS = {
    canvas: "infinite-canvas:canvas_store",
    assets: "infinite-canvas:asset_store",
};

const MIGRATION_FLAG = "legacy-migration-v1";

export type MigrationResult = {
    ran: boolean;
    projects: number;
    assets: number;
    convertedBlobs: number;
    error?: string;
};

export async function ensureLegacyMigration(): Promise<MigrationResult> {
    const alreadyDone = await readMeta<boolean>(MIGRATION_FLAG);
    if (alreadyDone) return { ran: false, projects: 0, assets: 0, convertedBlobs: 0 };

    let convertedBlobs = 0;
    try {
        const indexEntries: ProjectIndexEntry[] = [];
        const docs: ProjectDoc[] = [];
        const viewports: { id: string; viewport: ViewportTransform }[] = [];

        for (const project of await readLegacyProjects()) {
            const normalized = await normalizeLegacyProject(project, () => {
                convertedBlobs += 1;
            });
            docs.push(normalized.doc);
            viewports.push({ id: normalized.doc.id, viewport: project.viewport || { x: 0, y: 0, k: 1 } });
            indexEntries.push(normalized.index);
        }

        const assetRecords: AssetRecord[] = [];
        for (const asset of await readLegacyAssets()) {
            assetRecords.push(
                await normalizeLegacyAsset(asset, () => {
                    convertedBlobs += 1;
                }),
            );
        }

        if (indexEntries.length) await putProjectIndexEntries(indexEntries);
        for (const doc of docs) await putProjectDoc(doc);
        for (const record of viewports) await putProjectViewport(record);
        if (assetRecords.length) await putAssetRecords(assetRecords);

        await writeMeta(MIGRATION_FLAG, true);
        await writeMeta("legacy-migration-stats", { projects: docs.length, assets: assetRecords.length, convertedBlobs, at: new Date().toISOString() });
        return { ran: true, projects: docs.length, assets: assetRecords.length, convertedBlobs };
    } catch (error) {
        return { ran: false, projects: 0, assets: 0, convertedBlobs, error: error instanceof Error ? error.message : String(error) };
    }
}

async function readLegacyProjects(): Promise<LegacyProject[]> {
    const raw = await LEGACY_STATE.getItem<string>(LEGACY_KEYS.canvas);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as { state?: { projects?: LegacyProject[] } };
        return Array.isArray(parsed?.state?.projects) ? parsed.state.projects : [];
    } catch {
        return [];
    }
}

async function readLegacyAssets(): Promise<LegacyAsset[]> {
    const raw = await LEGACY_STATE.getItem<string>(LEGACY_KEYS.assets);
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw) as { state?: { assets?: LegacyAsset[] } };
        return Array.isArray(parsed?.state?.assets) ? parsed.state.assets : [];
    } catch {
        return [];
    }
}

async function normalizeLegacyProject(project: LegacyProject, onConverted: () => void) {
    const id = project.id;
    const updatedAt = project.updatedAt || project.createdAt || new Date().toISOString();
    const nodes = await Promise.all(
        (project.nodes || []).map(async (node) => {
            const metadata = node.metadata;
            if (!metadata) return node;
            let storageKey = metadata.storageKey;
            const content = metadata.content;
            if (!storageKey && typeof content === "string" && content.startsWith("data:")) {
                const stored = await putBlob(await dataUrlToBlob(content));
                storageKey = stored.key;
                onConverted();
            }
            const images = await Promise.all(
                (metadata.images || []).map(async (image) => {
                    if (image.storageKey || !image.content || !image.content.startsWith("data:")) return image;
                    const stored = await putBlob(await dataUrlToBlob(image.content));
                    onConverted();
                    return { ...image, storageKey: stored.key, content: "" };
                }),
            );
            return { ...node, metadata: { ...metadata, storageKey, content: storageKey ? "" : content, images } };
        }),
    );

    const chatSessions = await Promise.all(
        (project.chatSessions || []).map(async (session) => ({
            ...session,
            messages: await Promise.all(
                (session.messages || []).map(async (message) => ({
                    ...message,
                    references: await Promise.all(
                        (message.references || []).map(async (reference) => {
                            if (reference.storageKey) return { ...reference, dataUrl: "" };
                            if (!reference.dataUrl || !reference.dataUrl.startsWith("data:")) return reference;
                            const stored = await putBlob(await dataUrlToBlob(reference.dataUrl));
                            onConverted();
                            return { ...reference, storageKey: stored.key, dataUrl: "" };
                        }),
                    ),
                })),
            ),
        })),
    );

    const doc: ProjectDoc = {
        id,
        updatedAt,
        schemaVersion: STORAGE_SCHEMA_VERSION,
        state: {
            nodes,
            connections: project.connections || [],
            chatSessions,
            activeChatId: project.activeChatId || null,
            backgroundMode: project.backgroundMode || "lines",
            showImageInfo: project.showImageInfo ?? true,
        },
    };
    const index: ProjectIndexEntry = {
        id,
        title: project.title || "",
        createdAt: project.createdAt || updatedAt,
        updatedAt,
        nodeCount: nodes.length,
        connectionCount: (project.connections || []).length,
        coverKey: findCoverKey(nodes),
        schemaVersion: STORAGE_SCHEMA_VERSION,
    };
    return { doc, index };
}

async function normalizeLegacyAsset(asset: LegacyAsset, onConverted: () => void): Promise<AssetRecord> {
    const data: Record<string, unknown> = { ...(asset.data || {}) };
    const dataUrl = typeof data.dataUrl === "string" ? data.dataUrl : "";
    if (!data.storageKey && dataUrl.startsWith("data:")) {
        const stored = await putBlob(await dataUrlToBlob(dataUrl));
        data.storageKey = stored.key;
        onConverted();
    }
    return stripAssetUrls({
        id: asset.id,
        kind: asset.kind || "image",
        title: asset.title || "",
        coverUrl: asset.coverUrl || "",
        tags: asset.tags || [],
        source: asset.source,
        note: asset.note,
        createdAt: asset.createdAt || new Date().toISOString(),
        updatedAt: asset.updatedAt || asset.createdAt || new Date().toISOString(),
        metadata: asset.metadata,
        data,
    }) as AssetRecord;
}

function findCoverKey(nodes: CanvasNodeData[]): string | undefined {
    for (const node of nodes) {
        const key = node.metadata?.storageKey;
        if (key && (node.type === "image" || node.type === "video")) return key;
    }
    return undefined;
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
    const response = await fetch(dataUrl);
    return response.blob();
}

type LegacyProject = {
    id: string;
    title?: string;
    createdAt?: string;
    updatedAt?: string;
    nodes?: CanvasNodeData[];
    connections?: CanvasConnection[];
    chatSessions?: CanvasAssistantSession[];
    activeChatId?: string | null;
    backgroundMode?: CanvasBackgroundMode;
    showImageInfo?: boolean;
    viewport?: ViewportTransform;
};

type LegacyAsset = {
    id: string;
    kind?: string;
    title?: string;
    coverUrl?: string;
    tags?: string[];
    source?: string;
    note?: string;
    createdAt?: string;
    updatedAt?: string;
    metadata?: Record<string, unknown>;
    data?: Record<string, unknown>;
};
