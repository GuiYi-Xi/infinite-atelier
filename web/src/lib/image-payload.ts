// Gateways disagree about how an image comes back: OpenAI-style `b64_json`, a plain URL, a data
// URL, a bare base64 string, or Markdown when a chat model sits behind an OpenAI-compatible relay.
// Reading those shapes is guesswork, and a wrong guess fails silently - it yields a string that
// looks like an image reference but never renders, so the user sees a broken node instead of an
// error. Keeping the guesswork in one place is what stops the OpenAI path, the Gemini path and the
// user-script path from drifting apart, and what makes "is this an image?" answerable in one test.

/** True for a plain object; arrays are deliberately excluded because callers treat them as lists. */
export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Magic bytes for the formats a relay can plausibly return. Used both to label bare base64 with
 * its real type and to recognise an image body that arrived as raw bytes.
 */
export function sniffImageMime(bytes: Uint8Array): string | null {
    if (bytes.length < 4) return null;
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
    if (bytes.length > 11 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
    if (bytes[0] === 0x42 && bytes[1] === 0x4d) return "image/bmp";
    return null;
}

/** Standard base64 alphabet with optional padding. */
const BARE_BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** Below this length a stray token is a far more likely explanation than an encoded image. */
const MIN_BASE64_LENGTH = 64;
/** `![alt](url)` and `![alt](<url>)`, the shape chat-style relays embed images in. */
const MARKDOWN_IMAGE = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?\s*\)/;
/** The image fields a relay may use, ordered by how specific the name is. */
const IMAGE_FIELDS = ["b64_json", "dataUrl", "url", "image"] as const;

/**
 * Returns a URL the browser can load, or null when the value is not an image at all.
 * Null is load-bearing: callers use it to tell "the gateway sent an image" apart from "the gateway
 * sent an error message", so this must never guess. It is also idempotent - a value that is already
 * a data URL is returned untouched rather than wrapped a second time.
 */
export function parseImageReference(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (isLoadableImageUrl(trimmed)) return trimmed;
    const embedded = MARKDOWN_IMAGE.exec(trimmed)?.[1];
    if (embedded && isLoadableImageUrl(embedded)) return embedded;
    // Base64 is often wrapped across lines by gateways that pretty-print their JSON.
    const compact = trimmed.replace(/\s+/g, "");
    if (compact.length < MIN_BASE64_LENGTH || !BARE_BASE64.test(compact)) return null;
    // Decoding the head is what separates an encoded image from a long error message that happens
    // to use only base64 characters; wrapping the latter would create a reference that never renders.
    const head = decodeBase64Head(compact);
    if (!head) return null;
    return `data:${sniffImageMime(head) || "image/png"};base64,${compact}`;
}

/**
 * Reads the first usable image out of a response entry. Relays use `url` and `image` loosely, so
 * each field is passed through the same normalizer instead of being trusted by name.
 */
export function resolveImageEntry(entry: unknown): string | null {
    if (typeof entry === "string") return parseImageReference(entry);
    if (!isRecord(entry)) return null;
    for (const field of IMAGE_FIELDS) {
        const reference = parseImageReference(entry[field]);
        if (reference) return reference;
    }
    return null;
}

/**
 * Text fields a chat-style relay may hide the image in - a chat model behind an OpenAI-compatible
 * gateway answers with a completion envelope, not with a `data[]` entry. Values still have to go
 * through `parseImageReference` to tell an image from ordinary prose.
 */
export function collectChatImageCandidates(payload: Record<string, unknown>): string[] {
    const choices = Array.isArray(payload.choices) ? payload.choices : [];
    const candidates: unknown[] = [payload.content];
    for (const choice of choices) {
        if (!isRecord(choice)) continue;
        candidates.push(choice.text, choice.content);
        if (isRecord(choice.message)) candidates.push(choice.message.content);
    }
    return candidates.flatMap(readTextParts);
}

/** Message content is a string or a list of typed parts; only text parts can carry an image. */
function readTextParts(value: unknown): string[] {
    if (typeof value === "string") return [value];
    if (!Array.isArray(value)) return [];
    return value.flatMap((part) => (isRecord(part) ? readTextParts(part.text) : []));
}

function isLoadableImageUrl(value: string) {
    // A protocol-relative URL is resolved against the app origin, which is what a browser does too.
    return /^data:image\//i.test(value) || /^https?:\/\//i.test(value) || value.startsWith("//");
}

/** 24 base64 characters carry 18 bytes, more than every magic number needs; null means "not base64". */
function decodeBase64Head(base64: string): Uint8Array | null {
    try {
        const head = base64.slice(0, 24);
        const padded = head.padEnd(Math.ceil(head.length / 4) * 4, "=");
        return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
    } catch {
        return null;
    }
}
