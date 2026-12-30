import crypto from "node:crypto";

/**
 * Signed, self-contained one-time handoff codes for "sign in in the browser,
 * return to the desktop app".
 *
 * The payload carries the already-signed session token, so a code stays valid
 * for its short TTL even if the server restarts and an ephemeral DB (Render
 * free) is wiped between the browser sign-in and the desktop's exchange call.
 */

export const HANDOFF_TTL_MS = 3 * 60 * 1000;
/** A repeated delivery of the same code (auto deep link + manual click) is
 *  treated as a retry for this long after the first successful exchange. */
export const HANDOFF_REUSE_GRACE_MS = 2 * 60 * 1000;

const VERSION = "v1";

export interface HandoffPayload {
  token: string;
  next: string;
  exp: number;
  jti: string;
}

export function safeHandoffNext(raw: unknown): string {
  return typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//") ? raw : "/dashboard";
}

function sign(secret: string, body: string): string {
  return crypto.createHmac("sha256", secret).update(body).digest("base64url");
}

export function encodeHandoffCode(
  secret: string,
  token: string,
  next: string,
  now = Date.now(),
  ttlMs = HANDOFF_TTL_MS
): string {
  if (!secret) throw new Error("Handoff signing secret is required");
  const payload: HandoffPayload = {
    token,
    next: safeHandoffNext(next),
    exp: now + ttlMs,
    jti: crypto.randomBytes(12).toString("base64url")
  };
  const body = Buffer.from(JSON.stringify(payload), "utf-8").toString("base64url");
  return `${VERSION}.${body}.${sign(secret, body)}`;
}

export function decodeHandoffCode(secret: string, code: string, now = Date.now()): HandoffPayload | null {
  if (!secret || typeof code !== "string") return null;
  const parts = code.split(".");
  if (parts.length !== 3 || parts[0] !== VERSION) return null;
  const [, body, sig] = parts;
  if (!body || !sig) return null;

  const expected = sign(secret, body);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf-8")) as Partial<HandoffPayload>;
    if (
      !parsed ||
      typeof parsed.token !== "string" ||
      !parsed.token ||
      typeof parsed.exp !== "number" ||
      typeof parsed.jti !== "string" ||
      !parsed.jti
    ) {
      return null;
    }
    if (parsed.exp <= now) return null;
    return {
      token: parsed.token,
      next: safeHandoffNext(parsed.next),
      exp: parsed.exp,
      jti: parsed.jti
    };
  } catch {
    return null;
  }
}
