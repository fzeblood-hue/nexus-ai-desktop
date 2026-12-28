import { createWorker, type Worker } from "tesseract.js";

/**
 * Local OCR for chat image attachments. Free relay endpoints are text-only, so
 * screenshots/photos are read with tesseract when no vision relay is available.
 * A single worker is kept warm and reused; calls are serialized through a queue.
 */

let workerPromise: Promise<Worker> | null = null;
let queue: Promise<unknown> = Promise.resolve();

function decodeDataUrl(dataUrl: string): Buffer | null {
  if (typeof dataUrl !== "string") return null;
  const m = dataUrl.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,([\s\S]+)$/);
  if (!m) return null;
  try {
    return Buffer.from(m[1], "base64");
  } catch {
    return null;
  }
}

async function getWorker(): Promise<Worker> {
  if (!workerPromise) {
    workerPromise = createWorker("eng").catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

/** Read text from an image data URL. Returns "" on failure or when there is no text. */
export async function ocrDataUrl(dataUrl: string, timeoutMs = 25000): Promise<string> {
  const buf = decodeDataUrl(dataUrl);
  if (!buf) return "";

  const task = queue.then(async () => {
    const worker = await getWorker();
    const { data } = await worker.recognize(buf);
    const text = String(data?.text ?? "")
      .replace(/\r/g, "")
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return text.slice(0, 8000);
  });
  queue = task.catch(() => undefined);

  const timeout = new Promise<string>((resolve) => setTimeout(() => resolve(""), timeoutMs));
  return Promise.race([task.catch(() => ""), timeout]);
}
