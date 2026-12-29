export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_AVATAR_BYTES = 3 * 1024 * 1024; // 3 MB

export const ALLOWED_MIME: Record<string, string> = {
  "text/plain": "txt",
  "text/markdown": "md",
  "application/json": "json",
  "text/csv": "csv",
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
};

export type SniffedKind = "png" | "jpeg" | "gif" | "webp" | "pdf" | "text";

/** Image kinds a profile picture may use (animated GIFs allowed, SVG refused). */
export const AVATAR_KINDS: Record<string, { mime: string; ext: string }> = {
  png: { mime: "image/png", ext: "png" },
  jpeg: { mime: "image/jpeg", ext: "jpg" },
  gif: { mime: "image/gif", ext: "gif" },
  webp: { mime: "image/webp", ext: "webp" }
};

const MIME_KIND: Record<string, SniffedKind> = {
  "image/png": "png",
  "image/jpeg": "jpeg",
  "image/gif": "gif",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "text/plain": "text",
  "text/markdown": "text",
  "text/csv": "text",
  "application/json": "text"
};

function ascii(bytes: Uint8Array, start: number, len: number): string {
  let out = "";
  for (let i = 0; i < len; i++) out += String.fromCharCode(bytes[start + i] ?? 0);
  return out;
}

/** Identify the real file type from its leading bytes — never trust the client MIME. */
export function sniffBytes(bytes: Uint8Array): SniffedKind | null {
  if (!bytes || bytes.length === 0) return null;
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (bytes.length >= 6) {
    const gif = ascii(bytes, 0, 6);
    if (gif === "GIF87a" || gif === "GIF89a") return "gif";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
    return "webp";
  }
  if (bytes.length >= 5 && ascii(bytes, 0, 5) === "%PDF-") return "pdf";
  // Text is the only fallback: reject anything carrying NUL/control bytes in
  // the leading window that look like a binary blob wearing a text/* MIME.
  const probe = Math.min(bytes.length, 8192);
  for (let i = 0; i < probe; i++) {
    const b = bytes[i];
    if (b === 0) return null;
    const ok = b === 0x09 || b === 0x0a || b === 0x0d || (b >= 0x20 && b !== 0x7f);
    if (!ok) return null;
  }
  return "text";
}

export function isAllowedFile(mime: string, size: number): { ok: boolean; reason?: string } {
  if (size <= 0) return { ok: false, reason: "Empty file" };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, reason: "File exceeds 10 MB limit" };
  if (!ALLOWED_MIME[mime]) return { ok: false, reason: `Unsupported file type: ${mime}` };
  return { ok: true };
}

/** Check that the declared MIME and the actual bytes agree. */
export function validateFileBytes(
  mime: string,
  bytes: Uint8Array
): { ok: boolean; reason?: string; kind?: SniffedKind } {
  const expected = MIME_KIND[mime];
  if (!expected) return { ok: false, reason: `Unsupported file type: ${mime}` };
  const actual = sniffBytes(bytes);
  if (!actual) return { ok: false, reason: "File content is not a valid file of its type" };
  if (actual !== expected) {
    return { ok: false, reason: "File content does not match its type" };
  }
  return { ok: true, kind: actual };
}

/** Validate an uploaded profile picture and return its canonical MIME. */
export function validateAvatarBytes(bytes: Uint8Array): { ok: boolean; mime?: string; reason?: string } {
  if (!bytes || bytes.length === 0) return { ok: false, reason: "Empty file" };
  if (bytes.length > MAX_AVATAR_BYTES) return { ok: false, reason: "Profile picture must be 3 MB or smaller" };
  const kind = sniffBytes(bytes);
  if (!kind || !AVATAR_KINDS[kind]) {
    return { ok: false, reason: "Profile picture must be a PNG, JPG, WebP, or GIF image" };
  }
  return { ok: true, mime: AVATAR_KINDS[kind]!.mime };
}

/** True when a string is a safe data-URL image produced by validateAvatarBytes. */
export function isValidAvatarDataUrl(value: string): boolean {
  const match = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) return false;
  const bytes = Buffer.from(match[2]!, "base64");
  if (bytes.length > MAX_AVATAR_BYTES) return false;
  const kind = sniffBytes(bytes);
  const expected = match[1] === "jpeg" ? "jpeg" : match[1];
  return kind === expected;
}

export function isTextMime(mime: string): boolean {
  return mime.startsWith("text/") || mime === "application/json" || mime === "application/x-ndjson";
}

export function sanitizeFilename(name: string): string {
  const base = String(name ?? "").split(/[\\/]/).pop() ?? "";
  const cleaned = base
    .normalize("NFKC")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/^\.+/, "")
    .slice(0, 120);
  return cleaned || "file";
}
