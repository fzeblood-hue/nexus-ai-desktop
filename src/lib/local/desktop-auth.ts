import crypto from "node:crypto";
import { nowIso, type LocalDb } from "./store";

/**
 * One-time handoff codes for "sign in with your browser, return to the app".
 *
 * Flow:
 *  1. The desktop app opens the system browser at /login?desktop=1.
 *  2. After a successful sign-in (password or Google) the browser asks the
 *     server for a short-lived code bound to its session.
 *  3. The browser navigates to nexus://auth?code=… — Electron catches the
 *     deep link and exchanges the code (POST /api/desktop-auth/exchange)
 *     for the session token, sets the session cookie, and opens the app.
 */

export const HANDOFF_TTL_MS = 3 * 60 * 1000;

export function pruneDesktopLinks(db: LocalDb) {
  const now = Date.now();
  db.desktop_links = (db.desktop_links ?? []).filter((l) => {
    const expires = new Date(l.expires_at as string).getTime();
    return !l.used && expires > now;
  });
}

export function createHandoffCode(db: LocalDb, sessionToken: string, next = "/dashboard"): string {
  pruneDesktopLinks(db);
  const code = crypto.randomBytes(24).toString("base64url");
  const now = Date.now();
  const safeNext = typeof next === "string" && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
  db.desktop_links.push({
    code,
    session_token: sessionToken,
    next: safeNext,
    created_at: nowIso(),
    expires_at: new Date(now + HANDOFF_TTL_MS).toISOString(),
    used: false
  });
  return code;
}
