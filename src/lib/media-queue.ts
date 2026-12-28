/**
 * Pollinations' anonymous image tier throttles bursts (HTTP 402 with a
 * "retry after Ns" detail). Rather than failing the user's request, we keep a
 * short spacing between calls in-process and honor explicit Retry-after values
 * from the gateway when it actually pushes back. Same pattern as relay-queue,
 * separate bucket.
 */

// Healthy calls finish in ~0.3–3s — just space them slightly so bursts don't
// trip the limiter. A real 402 bumps nextSlotAt to the gateway's retry-after.
const COOLDOWN_MS = 1_200;
const MAX_WAIT_MS = 70_000;

let nextSlotAt = 0;
let chain: Promise<void> = Promise.resolve();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function noteMediaRetryAfter(seconds: number): void {
  const until = Date.now() + Math.max(1, seconds) * 1000 + 1000;
  if (until > nextSlotAt) nextSlotAt = until;
}

export async function acquireMediaSlot(): Promise<void> {
  let release!: () => void;
  const prev = chain;
  chain = new Promise<void>((r) => (release = r));
  await prev;

  try {
    const wait = Math.min(Math.max(0, nextSlotAt - Date.now()), MAX_WAIT_MS);
    if (wait > 0) await sleep(wait);
    nextSlotAt = Date.now() + COOLDOWN_MS;
  } finally {
    release();
  }
}

export function parseMediaRetryAfter(detail: string): number | null {
  const m = /retry after\s+(\d+)\s*s/i.exec(detail);
  if (m) return Number(m[1]);
  const h = /retry-after["':\s]+(\d+)/i.exec(detail);
  if (h) return Number(h[1]);
  return null;
}
