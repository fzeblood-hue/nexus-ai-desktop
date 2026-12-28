/**
 * Read an image file into a data URL, downscaling large photos/screenshots so
 * vision requests, chat history and uploads stay fast. Returns the original
 * data URL when it is already small enough or re-encoding fails.
 */
export async function compressImageFile(file: File): Promise<string> {
  const raw = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read image"));
    reader.readAsDataURL(file);
  });
  // Animated gifs are kept untouched (re-encoding would freeze them).
  if (file.type === "image/gif") return raw;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image"));
      el.src = raw;
    });
    const maxDim = 1600;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const needsResize = scale < 1;
    const needsShrink = raw.length > 2_500_000;
    if (!needsResize && !needsShrink) return raw;
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return raw;
    ctx.drawImage(img, 0, 0, w, h);
    // WebP keeps transparency + small size; fall back to JPEG if unsupported.
    const webp = canvas.toDataURL("image/webp", 0.9);
    const out = webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.88);
    return out.length < raw.length ? out : raw;
  } catch {
    return raw;
  }
}
