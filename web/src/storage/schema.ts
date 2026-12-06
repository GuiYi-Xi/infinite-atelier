import type { CanvasBackgroundMode } from "@/lib/canvas-theme";
import type { CanvasAssistantSession, CanvasConnection, CanvasNodeData, ViewportTransform } from "@/types/canvas";

export const STORAGE_SCHEMA_VERSION = 1;

/**
 * Lightweight project record kept in memory for the home/canvas lists. It never contains
 * nodes, so startup only pays for a few kilobytes per project instead of the whole library.
 */
export type ProjectIndexEntry = {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    nodeCount: number;
    connectionCount: number;
    /** Thumbnail key of the first image node, used for project card covers. */
    coverKey?: string;
    /** Approximate serialized size of the project document in bytes. */
    bytes?: number;
    schemaVersion: number;
};

/** The heavy part of a project: everything that used to live in the single canvas_store record. */
export type ProjectDocState = {
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    chatSessions: CanvasAssistantSession[];
    activeChatId: string | null;
    backgroundMode: CanvasBackgroundMode;
    showImageInfo: boolean;
};

export type ProjectDoc = {
    id: string;
    updatedAt: string;
    schemaVersion: number;
    state: ProjectDocState;
};

export type ProjectViewportRecord = {
    id: string;
    viewport: ViewportTransform;
};

export type MetaRecord = {
    key: string;
    value: unknown;
    updatedAt: string;
};

export type AssetRecord = {
    id: string;
    kind: string;
    title: string;
    coverUrl: string;
    tags: string[];
    source?: string;
    note?: string;
    createdAt: string;
    updatedAt: string;
    metadata?: Record<string, unknown>;
    data: Record<string, unknown>;
};

export type BlobRecord = {
    key: string;
    /** Missing when the bytes live in OPFS; the record then only carries metadata. */
    blob?: Blob;
    /** True when the bytes are stored in the Origin Private File System. */
    external?: boolean;
    mimeType: string;
    bytes: number;
    createdAt: string;
};

export type ThumbRecord = {
    key: string;
    blob: Blob;
    mimeType: string;
    bytes: number;
    width: number;
    height: number;
    createdAt: string;
};

export type RefRecord = {
    blobKey: string;
    refs: string[];
    updatedAt: string;
};
