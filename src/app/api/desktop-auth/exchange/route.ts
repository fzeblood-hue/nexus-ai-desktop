import { NextRequest, NextResponse } from "next/server";
import { publicUser, sessionSigningSecret, userFromToken } from "@/lib/local/server-client";
import { decodeHandoffCode, HANDOFF_REUSE_GRACE_MS, safeHandoffNext } from "@/lib/local/handoff-code";
import { pruneDesktopLinks } from "@/lib/local/desktop-auth";
import { readDb, writeDb } from "@/lib/local/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const INVALID_LINK = "This sign-in link is invalid or has expired. Start sign-in again from the app.";

function noStore(data: Record<string, unknown>, status = 200) {
  const res = NextResponse.json(data, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

async function handle(code: string | null) {
  if (!code) return noStore({ error: "Missing sign-in code." }, 400);

  const db = readDb();
  const now = Date.now();
  const links = db.desktop_links ?? [];
  const idx = links.findIndex((l) => l.code === code);

  let sessionToken: string | null = null;
  let next = "/dashboard";

  if (idx >= 0) {
    const link = links[idx];
    const expires = new Date(String(link.expires_at)).getTime();
    if (!Number.isFinite(expires) || expires <= now) {
      return noStore({ error: INVALID_LINK }, 400);
    }
    if (link.used) {
      // The browser page auto-fires nexus:// and also offers a manual button,
      // and the OS can deliver the same link twice. A repeat inside the grace
      // window is the same device finishing the same sign-in — return the
      // same session instead of a false "expired" failure.
      const usedAt = link.used_at ? new Date(String(link.used_at)).getTime() : 0;
      if (!Number.isFinite(usedAt) || usedAt <= 0 || now - usedAt > HANDOFF_REUSE_GRACE_MS) {
        return noStore({ error: INVALID_LINK }, 400);
      }
    } else {
      link.used = true;
      link.used_at = new Date(now).toISOString();
      writeDb(db);
    }
    sessionToken = typeof link.session_token === "string" ? link.session_token : null;
    next = safeHandoffNext(link.next);
  } else {
    // No DB row (server restarted between browser sign-in and exchange on
    // ephemeral hosting): the signed code carries everything it needs.
    const decoded = decodeHandoffCode(sessionSigningSecret(), code, now);
    if (!decoded) return noStore({ error: INVALID_LINK }, 400);
    sessionToken = decoded.token;
    next = decoded.next;
    db.desktop_links.push({
      code,
      session_token: sessionToken,
      next,
      created_at: new Date(now).toISOString(),
      expires_at: new Date(decoded.exp).toISOString(),
      used: true,
      used_at: new Date(now).toISOString()
    });
    pruneDesktopLinks(db);
    writeDb(db);
  }

  if (!sessionToken) return noStore({ error: INVALID_LINK }, 400);

  // Checks the DB session row, or falls back to the signed session token
  // (which recreates the user row after an ephemeral DB wipe).
  const user = userFromToken(sessionToken);
  if (!user) {
    return noStore({ error: "Your session expired. Start sign-in again from the app." }, 400);
  }

  return noStore({
    token: sessionToken,
    user: publicUser(user),
    next
  });
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  return handle(typeof body.code === "string" ? body.code : null);
}

export async function GET(request: NextRequest) {
  return handle(request.nextUrl.searchParams.get("code"));
}
