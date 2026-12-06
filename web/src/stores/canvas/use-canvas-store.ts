import { create } from "zustand";

import { nanoid } from "nanoid";
import i18n from "@/i18n";
import { stripVolatileUrls } from "@/storage/normalize";
import { ensureLegacyMigration } from "@/storage/migrate";
import { clearProjectStores, deleteProjectDocs, deleteProjectIndexEntries, deleteProjectViewports, loadAllProjectDocs, loadProjectDoc, loadProjectIndex, loadProjectViewport, putProjectDoc, putProjectIndexEntries, putProjectIndexEntry, putProjectViewport } from "@/storage/project-repo";
import { dropPendingSaves, flushPendingSaves, flushProjectSave, scheduleProjectSave } from "@/storage/save-coordinator";
import { STORAGE_SCHEMA_VERSION, type ProjectDoc, type ProjectIndexEntry } from "@/storage/schema";
import type { CanvasBackgroundMode } from "@/lib/canvas-theme";
import type { CanvasAssistantSession, CanvasConnection, CanvasNodeData, ViewportTransform } from "@/types/canvas";

export type CanvasProject = {
    id: string;
    title: string;
    createdAt: string;
    updatedAt: string;
    nodes: CanvasNodeData[];
    connections: CanvasConnection[];
    chatSessions: CanvasAssistantSession[];
    activeChatId: string | null;
    backgroundMode: CanvasBackgroundMode;
    showImageInfo: boolean;
    viewport: ViewportTransform;
};

/** Patch accepted by updateProject; viewport is stored separately from the heavy document. */
export type CanvasProjectPatch = Partial<Pick<CanvasProject, "nodes" | "connections" | "chatSessions" | "activeChatId" | "backgroundMode" | "showImageInfo" | "viewport">>;

type CanvasStore = {
    hydrated: boolean;
    /** Lightweight index kept in memory; never contains nodes. */
    projects: ProjectIndexEntry[];
    /** Only the project currently open on the canvas is materialised. */
    activeProject: CanvasProject | null;
    createProject: (title?: string) => string;
    importProject: (project: Partial<CanvasProject>) => string;
    openProject: (id: string) => Promise<CanvasProject | null>;
    /** Reads a project document without switching the active canvas. */
    loadProject: (id: string) => Promise<CanvasProject | null>;
    closeProject: () => void;
    renameProject: (id: string, title: string) => void;
    deleteProjects: (ids: string[]) => void;
    /** Replaces the whole library; used by backup restore. */
    replaceProjects: (projects: CanvasProject[]) => void;
    getAllProjects: () => Promise<CanvasProject[]>;
    updateProject: (id: string, patch: CanvasProjectPatch) => void;
    flush: (id?: string) => Promise<void>;
};

const initialViewport: ViewportTransform = { x: 0, y: 0, k: 1 };

export const useCanvasStore = create<CanvasStore>()((set, get) => ({
    hydrated: false,
    projects: [],
    activeProject: null,
    createProject: (title = i18n.t("canvas.project.untitled")) => {
        const now = new Date().toISOString();
        const id = nanoid();
        const entry: ProjectIndexEntry = { id, title, createdAt: now, updatedAt: now, nodeCount: 0, connectionCount: 0, schemaVersion: STORAGE_SCHEMA_VERSION };
        set((state) => ({ projects: [entry, ...state.projects] }));
        void putProjectIndexEntry(entry);
        return id;
    },
    importProject: (source) => {
        const now = new Date().toISOString();
        const id = nanoid();
        const project: CanvasProject = {
            id,
            title: source.title || i18n.t("canvas.project.imported"),
            createdAt: source.createdAt || now,
            updatedAt: now,
            nodes: source.nodes || [],
            connections: source.connections || [],
            chatSessions: source.chatSessions || [],
            activeChatId: source.activeChatId || null,
            backgroundMode: source.backgroundMode || "lines",
            showImageInfo: source.showImageInfo ?? true,
            viewport: source.viewport || initialViewport,
        };
        set((state) => ({ projects: upsertIndex(state.projects, indexFromProject(project)) }));
        void persistProject(project);
        return id;
    },
    openProject: async (id) => {
        const entry = get().projects.find((item) => item.id === id);
        if (!entry) return null;
        const project = await readProject(entry);
        set({ activeProject: project });
        return project;
    },
    loadProject: async (id) => {
        const entry = get().projects.find((item) => item.id === id);
        return entry ? readProject(entry) : null;
    },
    closeProject: () => set({ activeProject: null }),
    renameProject: (id, title) => {
        const trimmed = title.trim();
        let updated: ProjectIndexEntry | undefined;
        set((state) => ({
            projects: state.projects.map((entry) => {
                if (entry.id !== id) return entry;
                updated = { ...entry, title: trimmed || entry.title, updatedAt: new Date().toISOString() };
                return updated;
            }),
            activeProject: state.activeProject?.id === id ? { ...state.activeProject, title: trimmed || state.activeProject.title, updatedAt: new Date().toISOString() } : state.activeProject,
        }));
        if (updated) void putProjectIndexEntry(updated);
    },
    deleteProjects: (ids) => {
        if (!ids.length) return;
        void (async () => {
            await dropPendingSaves(ids);
            await deleteProjectIndexEntries(ids);
            await deleteProjectDocs(ids);
            await deleteProjectViewports(ids);
        })();
        set((state) => ({
            projects: state.projects.filter((entry) => !ids.includes(entry.id)),
            activeProject: state.activeProject && ids.includes(state.activeProject.id) ? null : state.activeProject,
        }));
    },
    replaceProjects: (projects) => {
        set({ projects: projects.map(indexFromProject), activeProject: null });
        void (async () => {
            await clearProjectStores();
            await writeProjects(projects);
        })();
    },
    getAllProjects: async () => {
        const entries = get().projects;
        const [docs, viewports] = await Promise.all([loadAllProjectDocs(), Promise.all(entries.map((entry) => loadProjectViewport(entry.id)))]);
        const byId = new Map(docs.map((doc) => [doc.id, doc]));
        return entries.map((entry, position) => projectFromRecord(entry, byId.get(entry.id), viewports[position]?.viewport));
    },
    updateProject: (id, patch) => {
        const current = get().activeProject;
        if (!current || current.id !== id) return;
        const updatedAt = new Date().toISOString();
        const next: CanvasProject = { ...current, ...patch, updatedAt };
        const index = indexFromProject(next);
        set((state) => ({ activeProject: next, projects: upsertIndex(state.projects, index) }));
        const viewportOnly = Object.keys(patch).every((key) => key === "viewport");
        if (viewportOnly) {
            scheduleProjectSave(id, { viewport: { id, viewport: next.viewport } });
            return;
        }
        scheduleProjectSave(id, {
            doc: {
                id,
                updatedAt,
                schemaVersion: STORAGE_SCHEMA_VERSION,
                state: stripVolatileUrls({
                    nodes: next.nodes,
                    connections: next.connections,
                    chatSessions: next.chatSessions,
                    activeChatId: next.activeChatId,
                    backgroundMode: next.backgroundMode,
                    showImageInfo: next.showImageInfo,
                }),
            },
            index,
            viewport: { id, viewport: next.viewport },
        });
    },
    flush: async (id) => {
        if (id) await flushProjectSave(id);
        else await flushPendingSaves();
    },
}));

function indexFromProject(project: CanvasProject): ProjectIndexEntry {
    return {
        id: project.id,
        title: project.title,
        createdAt: project.createdAt,
        updatedAt: project.updatedAt,
        nodeCount: project.nodes.length,
        connectionCount: project.connections.length,
        coverKey: findCoverKey(project.nodes),
        schemaVersion: STORAGE_SCHEMA_VERSION,
    };
}

function findCoverKey(nodes: CanvasNodeData[]): string | undefined {
    for (const node of nodes) {
        const key = node.metadata?.storageKey;
        if (key && (node.type === "image" || node.type === "video")) return key;
    }
    return undefined;
}

function upsertIndex(entries: ProjectIndexEntry[], next: ProjectIndexEntry): ProjectIndexEntry[] {
    const without = entries.filter((entry) => entry.id !== next.id);
    return [next, ...without].sort((left, right) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime());
}

async function readProject(entry: ProjectIndexEntry): Promise<CanvasProject> {
    const [doc, viewport] = await Promise.all([loadProjectDoc(entry.id), loadProjectViewport(entry.id)]);
    return projectFromRecord(entry, doc, viewport?.viewport);
}

function projectFromRecord(entry: ProjectIndexEntry, doc: ProjectDoc | undefined, viewport?: ViewportTransform): CanvasProject {
    return {
        id: entry.id,
        title: entry.title,
        createdAt: entry.createdAt,
        updatedAt: entry.updatedAt,
        nodes: doc?.state.nodes || [],
        connections: doc?.state.connections || [],
        chatSessions: doc?.state.chatSessions || [],
        activeChatId: doc?.state.activeChatId ?? null,
        backgroundMode: doc?.state.backgroundMode || "lines",
        showImageInfo: doc?.state.showImageInfo ?? true,
        viewport: viewport || initialViewport,
    };
}

async function persistProject(project: CanvasProject): Promise<void> {
    await putProjectIndexEntry(indexFromProject(project));
    await putProjectDoc({
        id: project.id,
        updatedAt: project.updatedAt,
        schemaVersion: STORAGE_SCHEMA_VERSION,
        state: stripVolatileUrls({
            nodes: project.nodes,
            connections: project.connections,
            chatSessions: project.chatSessions,
            activeChatId: project.activeChatId,
            backgroundMode: project.backgroundMode,
            showImageInfo: project.showImageInfo,
        }),
    });
    await putProjectViewport({ id: project.id, viewport: project.viewport });
}

let hydrationPromise: Promise<void> | null = null;

/**
 * Splits the legacy single-document store and loads only the project index. The promise is
 * shared so the asset store cannot start reading before the migration has finished.
 */
export function hydrateCanvasStore(): Promise<void> {
    if (!hydrationPromise) hydrationPromise = runCanvasHydration();
    return hydrationPromise;
}

async function runCanvasHydration(): Promise<void> {
    try {
        const migration = await ensureLegacyMigration();
        if (migration.error) console.warn("[storage] legacy migration failed", migration.error);
        const projects = await loadProjectIndex();
        useCanvasStore.setState({ projects, hydrated: true });
    } catch (error) {
        console.warn("[storage] canvas store hydration failed", error);
        useCanvasStore.setState({ hydrated: true });
    }
}

void hydrateCanvasStore();

/** Bulk write used by backup restore after replaceProjects cleared the stores. */
export async function writeProjects(projects: CanvasProject[]): Promise<void> {
    await putProjectIndexEntries(projects.map(indexFromProject));
    for (const project of projects) await persistProject(project);
}
