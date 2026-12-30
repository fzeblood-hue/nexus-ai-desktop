import { nowIso, type LocalDb } from "./store";
import { sessionSigningSecret } from "./server-client";
import { HANDOFF_TTL_MS, encodeHandoffCode, safeHandoffNext } from "./handoff-code";

/**
 * One-time handoff codes for "sign in with your browser, return to the app".
 *
 * Flow:
 *  1. The desktop app opens the system browser at /login?desktop=1.
 *  2. After a successful sign-in (password or Google) the browser asks the
 *     server for a short-lived code bound to its session.
 *  3. The browser navigates to /app-auth/complete, which fires
 *     nexus://auth?code=… — Electron catches the deep link and exchanges the
 *     code (POST /api/desktop-auth/exchange) for the session token, sets the
 *     session cookie, and opens the app.
 *
 * Codes are HMAC-signed and self-contained (the session token travels inside
 * the signed payload), so they still redeem after a server restart wipes an
 * ephemeral DB. The DB row is kept for replay tracking and idempotent retries.
 */

export { HANDOFF_TTL_MS };

const MAX_STORED_LINKS = 200;

export function pruneDesktopLinks(db: LocalDb) {
  const now = Date.now();
  // Keep used links until they expire: a duplicate delivery of the same code
  // gets an idempotent retry inside HANDOFF_REUSE_GRACE_MS.
  const live = (db.desktop_links ?? []).filter((l) => {
    const expires = new Date(l.expires_at as string).getTime();
    return Number.isFinite(expires) && expires > now;
  });
  db.desktop_links = live.length > MAX_STORED_LINKS ? live.slice(live.length - MAX_STORED_LINKS) : live;
}

export function createHandoffCode(db: LocalDb, sessionToken: string, next = "/dashboard"): string {
  pruneDesktopLinks(db);
  const safeNext = safeHandoffNext(next);
  const now = Date.now();
  const code = encodeHandoffCode(sessionSigningSecret(), sessionToken, safeNext, now, HANDOFF_TTL_MS);
  db.desktop_links.push({
    code,
    session_token: sessionToken,
    next: safeNext,
    created_at: nowIso(),
    expires_at: new Date(now + HANDOFF_TTL_MS).toISOString(),
    used: false
  });
  if (db.desktop_links.length > MAX_STORED_LINKS) {
    db.desktop_links = db.desktop_links.slice(db.desktop_links.length - MAX_STORED_LINKS);
  }
  return code;
}
