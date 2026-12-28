/**
 * Renders a short cinematic WebM clip from generated keyframes entirely in the
 * browser: Ken-Burns pan/zoom, crossfades between frames, canvas capture into
 * MediaRecorder. No server video encoder required.
 */

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load generated frame"));
    img.src = src;
  });
}

function pickMime(): string {
  if (typeof MediaRecorder === "undefined") return "";
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4"
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c)) return c;
  }
  return "";
}

export interface RenderClipOptions {
  width?: number;
  height?: number;
  secondsPerFrame?: number;
  fps?: number;
  fadeSeconds?: number;
  signal?: AbortSignal;
}

export async function renderClipFromFrames(
  frameSources: string[],
  options: RenderClipOptions = {}
): Promise<string> {
  if (frameSources.length === 0) throw new Error("No frames to render");
  const mime = pickMime();
  if (!mime) throw new Error("This browser cannot record video clips");

  const width = options.width ?? 896;
  const height = options.height ?? 504;
  const secondsPerFrame = options.secondsPerFrame ?? 2.4;
  const fps = options.fps ?? 30;
  const fade = options.fadeSeconds ?? 0.45;

  const images = await Promise.all(frameSources.map(loadImage));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D context unavailable");

  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 5_000_000 });
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const done = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mime }));
    recorder.onerror = () => reject(new Error("Video recording failed"));
  });

  const drawCover = (img: HTMLImageElement, scale: number, panX: number, panY: number, alpha: number) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#07060b";
    ctx.fillRect(0, 0, width, height);
    const baseScale = Math.max(width / img.naturalWidth, height / img.naturalHeight);
    const w = img.naturalWidth * baseScale * scale;
    const h = img.naturalHeight * baseScale * scale;
    const x = (width - w) / 2 + panX * (width - w) / 2;
    const y = (height - h) / 2 + panY * (height - h) / 2;
    ctx.drawImage(img, x, y, w, h);
    ctx.restore();
  };

  const totalSeconds = images.length * secondsPerFrame;
  const startedAt = performance.now();
  recorder.start(250);

  await new Promise<void>((resolve, reject) => {
    const tick = () => {
      if (options.signal?.aborted) {
        reject(new DOMException("Aborted", "AbortError"));
        return;
      }
      const elapsed = (performance.now() - startedAt) / 1000;
      if (elapsed >= totalSeconds) {
        resolve();
        return;
      }
      const idx = Math.min(images.length - 1, Math.floor(elapsed / secondsPerFrame));
      const local = Math.min(1, (elapsed - idx * secondsPerFrame) / secondsPerFrame);

      ctx.fillStyle = "#07060b";
      ctx.fillRect(0, 0, width, height);

      // Current frame: alternating zoom-in / zoom-out with gentle pan.
      const dir = idx % 2 === 0 ? 1 : -1;
      const scaleA = 1.04 + local * 0.1;
      const panA = (local - 0.5) * 0.12 * dir;
      drawCover(images[idx], scaleA, panA, -panA * 0.4, 1);

      // Crossfade toward the next frame near the end of this frame's window.
      const fadeWindow = fade / secondsPerFrame;
      if (idx < images.length - 1 && local > 1 - fadeWindow) {
        const t = (local - (1 - fadeWindow)) / fadeWindow;
        const nextLocal = (elapsed - (idx + 1) * secondsPerFrame) / secondsPerFrame;
        const scaleB = 1.04 + Math.max(0, nextLocal) * 0.1;
        drawCover(images[idx + 1], scaleB, 0, 0, Math.min(1, t));
      }

      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }).catch((err) => {
    try {
      if (recorder.state !== "inactive") recorder.stop();
    } catch {
      // ignore
    }
    throw err;
  });

  if (recorder.state !== "inactive") recorder.stop();
  stream.getTracks().forEach((t) => t.stop());
  const blob = await done;
  return URL.createObjectURL(blob);
}
