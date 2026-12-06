import { putProjectDoc, putProjectIndexEntry, putProjectViewport } from "@/storage/project-repo";
import type { ProjectDoc, ProjectIndexEntry, ProjectViewportRecord } from "@/storage/schema";

// Coalesces all writes for a project into one idle flush. Before this refactor every edit
// rewrote the whole library document; now a save touches only the project that changed.
const SAVE_DELAY_MS = 400;

type SavePayload = {
    doc?: ProjectDoc;
    index?: ProjectIndexEntry;
    viewport?: ProjectViewportRecord;
};

const pending = new Map<string, SavePayload>();
let timer: ReturnType<typeof setTimeout> | null = null;

export function scheduleProjectSave(id: string, payload: SavePayload) {
    const previous = pending.get(id);
    pending.set(id, previous ? { ...previous, ...payload } : payload);
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
        timer = null;
        void flushPendingSaves();
    }, SAVE_DELAY_MS);
}

export async function flushPendingSaves(): Promise<void> {
    if (timer) {
        clearTimeout(timer);
        timer = null;
    }
    if (!pending.size) return;
    const entries = Array.from(pending.entries());
    pending.clear();
    await Promise.all(entries.map(([id, payload]) => persist(id, payload)));
}

export async function flushProjectSave(id: string): Promise<void> {
    const payload = pending.get(id);
    if (!payload) return;
    pending.delete(id);
    await persist(id, payload);
}

async function persist(id: string, payload: SavePayload) {
    try {
        if (payload.doc) await putProjectDoc(payload.doc);
        if (payload.index) await putProjectIndexEntry(payload.index);
        if (payload.viewport) await putProjectViewport(payload.viewport);
    } catch (error) {
        // Keep the payload queued so a later flush can retry instead of silently losing edits.
        const previous = pending.get(id);
        pending.set(id, previous ? { ...payload, ...previous } : payload);
        console.warn("[storage] project save failed", id, error);
    }
}

export async function dropPendingSaves(ids: string[]): Promise<void> {
    for (const id of ids) pending.delete(id);
}

if (typeof window !== "undefined") {
    // visibilitychange fires more reliably than pagehide before a tab is frozen or closed.
    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") void flushPendingSaves();
    });
    window.addEventListener("pagehide", () => void flushPendingSaves());
}
