import { StoreName, idbClear, idbDeleteMany, idbGet, idbGetAll, idbPut, idbPutMany } from "@/storage/idb";
import type { ProjectDoc, ProjectIndexEntry, ProjectViewportRecord } from "@/storage/schema";

const PROJECT_INDEX_ORDER = (left: ProjectIndexEntry, right: ProjectIndexEntry) => new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();

/** Loads only the lightweight index; this is what the app keeps in memory at startup. */
export async function loadProjectIndex(): Promise<ProjectIndexEntry[]> {
    const entries = await idbGetAll<ProjectIndexEntry>(StoreName.ProjectIndex);
    return entries.sort(PROJECT_INDEX_ORDER);
}

export async function putProjectIndexEntry(entry: ProjectIndexEntry): Promise<void> {
    await idbPut(StoreName.ProjectIndex, entry);
}

export async function putProjectIndexEntries(entries: ProjectIndexEntry[]): Promise<void> {
    await idbPutMany(StoreName.ProjectIndex, entries);
}

export async function deleteProjectIndexEntries(ids: string[]): Promise<void> {
    await idbDeleteMany(StoreName.ProjectIndex, ids);
}

export async function loadProjectDoc(id: string): Promise<ProjectDoc | undefined> {
    return idbGet<ProjectDoc>(StoreName.ProjectDocs, id);
}

export async function putProjectDoc(doc: ProjectDoc): Promise<void> {
    await idbPut(StoreName.ProjectDocs, doc);
}

export async function putProjectDocs(docs: ProjectDoc[]): Promise<void> {
    await idbPutMany(StoreName.ProjectDocs, docs);
}

export async function deleteProjectDocs(ids: string[]): Promise<void> {
    await idbDeleteMany(StoreName.ProjectDocs, ids);
}

export async function loadAllProjectDocs(): Promise<ProjectDoc[]> {
    return idbGetAll<ProjectDoc>(StoreName.ProjectDocs);
}

export async function loadProjectViewport(id: string): Promise<ProjectViewportRecord | undefined> {
    return idbGet<ProjectViewportRecord>(StoreName.ProjectViewports, id);
}

export async function putProjectViewport(record: ProjectViewportRecord): Promise<void> {
    await idbPut(StoreName.ProjectViewports, record);
}

export async function deleteProjectViewports(ids: string[]): Promise<void> {
    await idbDeleteMany(StoreName.ProjectViewports, ids);
}

/**
 * Walks every project document and returns the set of blob keys they reference. Used by
 * storage garbage collection; deletion is rare, so a single full pass is acceptable and
 * far safer than a reference counter that can drift after a crash.
 */
export async function clearProjectStores(): Promise<void> {
    await Promise.all([idbClear(StoreName.ProjectIndex), idbClear(StoreName.ProjectDocs), idbClear(StoreName.ProjectViewports)]);
}

export async function collectProjectBlobKeys(): Promise<Set<string>> {
    const docs = await loadAllProjectDocs();
    const keys = new Set<string>();
    for (const doc of docs) collectKeys(doc.state, keys);
    return keys;
}

function collectKeys(value: unknown, keys: Set<string>) {
    if (!value || typeof value !== "object") return;
    if ("storageKey" in value && typeof (value as { storageKey?: unknown }).storageKey === "string") keys.add((value as { storageKey: string }).storageKey);
    for (const item of Object.values(value)) {
        if (Array.isArray(item)) item.forEach((child) => collectKeys(child, keys));
        else collectKeys(item, keys);
    }
}
