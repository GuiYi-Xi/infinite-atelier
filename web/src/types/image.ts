export type ReferenceImage = {
    id: string;
    name: string;
    type: string;
    dataUrl: string;
    url?: string;
    storageKey?: string;
};

/** One image returned by a generation call; `dataUrl` is a data URL or a remote URL the browser can load. */
export type GeneratedImage = {
    id: string;
    dataUrl: string;
};
