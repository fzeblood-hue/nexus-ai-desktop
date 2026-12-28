import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { SESSION_COOKIE, requestIsHttps } from "@/lib/local/server-client";
import { readDb, writeDb, nowIso } from "@/lib/local/store";

export const dynamic = "force-dynamic";

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function clearSessionCookie(res: NextResponse, request: NextRequest) {
  res.cookies.set(SESSION_COOKIE, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: requestIsHttps(request),
    path: "/",
    maxAge: 0
  });
}

/** Look up a still-valid, unused delete request for this raw token. */
function findRequest(token: string) {
  if (!token) return null;
  const db = readDb();
  const hash = hashToken(token);
  const req = (db.delete_requests || []).find(
    (r) => r.token_hash === hash && !r.used_at && new Date(String(r.expires_at)).getTime() > Date.now()
  );
  return req ? { db, req } : null;
}

/** GET — lets the confirm page check whether a link is valid before showing the button. */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const found = findRequest(token);
  if (!found) {
    return NextResponse.json(
      { valid: false, error: "This link is invalid or has expired. Request a new one from Settings → Data." },
      { status: 400, headers: { "Cache-Control": "no-store" } }
    );
  }
  return NextResponse.json(
    { valid: true, email: found.req.email, expiresAt: found.req.expires_at },
    { headers: { "Cache-Control": "no-store" } }
  );
}

/** POST — the actual deletion, only ever triggered by the emailed link. */
export async function POST(request: NextRequest) {
  let token = request.nextUrl.searchParams.get("token") || "";
  if (!token) {
    try {
      const body = (await request.json()) as { token?: string };
      token = typeof body.token === "string" ? body.token : "";
    } catch {
      // no body
    }
  }

  const found = findRequest(token);
  if (!found) {
    const res = NextResponse.json(
      { error: "This link is invalid or has expired. Request a new one from Settings → Data." },
      { status: 400 }
    );
    return res;
  }

  const { db, req } = found;
  const userId = String(req.user_id);

  // Invalidate the token first so it can never be replayed.
  req.used_at = nowIso();
  writeDb(db);

  const admin = createAdminClient();

  // Remove stored uploads for this user (best-effort; DB rows cascade).
  try {
    const { data: files } = await admin
      .from("uploaded_files")
      .select("storage_path")
      .eq("user_id", userId);
    const paths = (files ?? [])
      .map((f) => (f as { storage_path?: string }).storage_path)
      .filter((p): p is string => Boolean(p));
    if (paths.length > 0) {
      await admin.storage.from("uploads").remove(paths);
    }
  } catch {
    // storage cleanup is best-effort
  }

  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    // Allow the user to retry with the same link if deletion failed.
    const retryDb = readDb();
    const retryReq = (retryDb.delete_requests || []).find((r) => r.id === req.id);
    if (retryReq) {
      retryReq.used_at = null;
      writeDb(retryDb);
    }
    return NextResponse.json({ error: "Failed to delete account" }, { status: 500 });
  }

  // Clean up any leftover delete requests for this user.
  const finalDb = readDb();
  finalDb.delete_requests = (finalDb.delete_requests || []).filter((r) => r.user_id !== userId);
  writeDb(finalDb);

  const res = NextResponse.json({ ok: true, deleted: true, email: req.email });
  clearSessionCookie(res, request);
  return res;
}
