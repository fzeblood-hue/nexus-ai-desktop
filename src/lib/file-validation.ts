export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB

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

export function isAllowedFile(mime: string, size: number): { ok: boolean; reason?: string } {
  if (size <= 0) return { ok: false, reason: "Empty file" };
  if (size > MAX_UPLOAD_BYTES) return { ok: false, reason: "File exceeds 10 MB limit" };
  if (!ALLOWED_MIME[mime]) return { ok: false, reason: `Unsupported file type: ${mime}` };
  return { ok: true };
}

export function isTextMime(mime: string): boolean {
  return mime.startsWith("text/") || mime === "application/json" || mime === "application/x-ndjson";
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || "file";
}
