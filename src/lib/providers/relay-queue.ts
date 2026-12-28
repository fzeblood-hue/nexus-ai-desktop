/**
 * Pollinations' anonymous tier allows 1 reply every 45 seconds per network,
 * and every relayed model shares that single bucket. Instead of surfacing
 * "rate limit" errors to users, we serialize relay calls in-process and
 * space them out; callers wait for their turn (abortable via signal).
 */

const COOLDOWN_MS = 47_000; // 45s limit + small safety margin
const MAX_WAIT_MS = 70_000; // hard cap per acquire (single retry window)

let nextSlotAt = 0;
let chain: Promise<void> = Promise.resolve();

function sleep(ms: number, signal?: AbortSignal): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve(false);
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve(true);
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/** Called when the upstream tells us exactly how long to wait. */
export function noteRelayRetryAfter(seconds: number): void {
  const until = Date.now() + Math.max(1, seconds) * 1000 + 1000;
  if (until > nextSlotAt) nextSlotAt = until;
}

/**
 * Reserves the next relay slot. Resolves true when it's safe to call the
 * upstream, or false if the caller aborted while waiting.
 */
export async function acquireRelaySlot(signal?: AbortSignal): Promise<boolean> {
  let release!: () => void;
  const prev = chain;
  chain = new Promise<void>((r) => (release = r));
  await prev;

  try {
    const wait = Math.min(Math.max(0, nextSlotAt - Date.now()), MAX_WAIT_MS);
    if (wait > 0) {
      const ok = await sleep(wait, signal);
      if (!ok) return false;
    }
    nextSlotAt = Date.now() + COOLDOWN_MS;
    return true;
  } finally {
    release();
  }
}

/** Parses the retry window out of a Pollinations FREE_LIMIT error body. */
export function parseRetryAfterSeconds(detail: string): number | null {
  const m = /retry after\s+(\d+)\s*s/i.exec(detail);
  if (m) return Number(m[1]);
  return null;
}
