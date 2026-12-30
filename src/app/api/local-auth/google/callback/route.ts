import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import {
  GOOGLE_PREFILL_COOKIE,
  GOOGLE_PREFILL_TTL_SECONDS,
  GOOGLE_STATE_COOKIE,
  exchangeGoogleCode,
  getGoogleConfig,
  googleRedirectUri
} from "@/lib/local/google-oauth";
import {
  SESSION_COOKIE,
  createSession,
  publicUser,
  requestIsHttps,
  sessionCookieOptions
} from "@/lib/local/server-client";
import { createHandoffCode } from "@/lib/local/desktop-auth";
import { publicOrigin } from "@/lib/local/request-origin";
import { readDb, writeDb, newId, nowIso, type LocalDb } from "@/lib/local/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(origin: string, message: string, desktop = false, secure = origin.startsWith("https://")) {
  const url = new URL("/login", origin);
  url.searchParams.set("error", message);
  if (desktop) url.searchParams.set("desktop", "1");
  const res = NextResponse.redirect(url);
  res.cookies.set(GOOGLE_STATE_COOKIE, "", {
    ...sessionCookieOptions(0, secure),
    maxAge: 0
  });
  return res;
}

function ensureProfile(db: LocalDb, userId: string, email: string, fullName: string, avatarUrl: string | null) {
  if (!db.profiles.some((p) => p.id === userId)) {
    db.profiles.push({
      id: userId,
      email,
      full_name: fullName,
      avatar_url: avatarUrl,
      created_at: nowIso(),
      updated_at: nowIso()
    });
  }
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  // Public origin (not nextUrl.origin, which is the internal bind address
  // behind Render's proxy) — redirects must land on the host the user is on.
  const origin = publicOrigin(request);
  const secure = requestIsHttps(request);
  const nextParam = searchParams.get("next");
  const errorParam = searchParams.get("error");

  // Always read redirect target from the signed-state cookie, never trust a raw `next` query.
  const stateRaw = request.cookies.get(GOOGLE_STATE_COOKIE)?.value;
  let expectedState = "";
  let next = "/dashboard";
  let desktop = false;
  let prefill = false;
  if (stateRaw) {
    try {
      const parsed = JSON.parse(Buffer.from(stateRaw, "base64url").toString("utf-8")) as {
        state?: string;
        next?: string;
        desktop?: boolean;
        prefill?: boolean;
      };
      expectedState = parsed.state ?? "";
      desktop = parsed.desktop === true;
      prefill = parsed.prefill === true;
      if (typeof parsed.next === "string" && parsed.next.startsWith("/") && !parsed.next.startsWith("//")) {
        next = parsed.next;
      }
    } catch {
      // malformed state cookie — handled below
    }
  }

  if (errorParam) {
    const desc = searchParams.get("error_description") || errorParam;
    return fail(origin, `Google sign-in was cancelled or denied: ${desc}`, desktop, secure);
  }

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (!code || !state) return fail(origin, "Google did not return an authorization code.", desktop, secure);

  if (!expectedState || !state || state.length !== expectedState.length ||
      !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(expectedState))) {
    return fail(origin, "Google sign-in state mismatch — please try again.", desktop, secure);
  }

  const cfg = getGoogleConfig();
  if (!cfg) return fail(origin, "Google sign-in is not configured on this server.", desktop, secure);

  const redirectUri = googleRedirectUri(origin);
  const { profile, error } = await exchangeGoogleCode(cfg, code, redirectUri);
  if (error || !profile) {
    const hint = /redirect_uri/i.test(error ?? "")
      ? ` Add ${redirectUri} to the Google OAuth client's Authorized redirect URIs.`
      : "";
    return fail(origin, `${error || "Google sign-in failed."}${hint}`, desktop, secure);
  }

  if (!profile.email_verified) {
    return fail(origin, "Your Google account email is not verified.", desktop, secure);
  }

  // Prefill flow: Google is used only to fill in the sign-up form (name + email).
  // No account is created and no session is started — the user sets a password
  // and confirms the form themselves.
  if (prefill) {
    const payload = Buffer.from(
      JSON.stringify({ name: profile.name ?? "", email: profile.email, picture: profile.picture ?? "" }),
      "utf-8"
    ).toString("base64url");
    const target = new URL("/register", origin);
    target.searchParams.set("prefill", "1");
    if (desktop) target.searchParams.set("desktop", "1");
    const res = NextResponse.redirect(target);
    res.cookies.set(GOOGLE_PREFILL_COOKIE, payload, {
      ...sessionCookieOptions(GOOGLE_PREFILL_TTL_SECONDS, secure),
      httpOnly: true,
      sameSite: "lax"
    });
    res.cookies.set(GOOGLE_STATE_COOKIE, "", { ...sessionCookieOptions(0, secure), maxAge: 0 });
    return res;
  }

  const db = readDb();
  let user = db.users.find((u) => (u.email as string) === profile.email);

  if (!user) {
    const id = newId();
    const fullName = (profile.name ?? "").slice(0, 100);
    user = {
      id,
      email: profile.email,
      password_hash: null,
      full_name: fullName,
      avatar_url: profile.picture ?? null,
      google_id: profile.sub,
      user_metadata: {
        full_name: fullName,
        avatar_url: profile.picture ?? null,
        provider: "google"
      },
      created_at: nowIso(),
      last_sign_in_at: nowIso()
    };
    db.users.push(user);
    ensureProfile(db, id, profile.email, fullName, profile.picture ?? null);
  } else {
    // Existing email account (password or prior Google) — link the Google identity.
    const idx = db.users.findIndex((u) => u.id === user!.id);
    db.users[idx].google_id = db.users[idx].google_id ?? profile.sub;
    db.users[idx].last_sign_in_at = nowIso();
    if (!db.users[idx].full_name && profile.name) db.users[idx].full_name = profile.name.slice(0, 100);
    if (!db.users[idx].avatar_url && profile.picture) db.users[idx].avatar_url = profile.picture;
    const pIdx = db.profiles.findIndex((p) => p.id === user!.id);
    if (pIdx >= 0) {
      if (!db.profiles[pIdx].full_name && profile.name) db.profiles[pIdx].full_name = profile.name.slice(0, 100);
      if (!db.profiles[pIdx].avatar_url && profile.picture) db.profiles[pIdx].avatar_url = profile.picture;
      db.profiles[pIdx].updated_at = nowIso();
    }
    user = db.users[idx];
  }

  const token = createSession(db, user.id as string);

  // Desktop handoff: send the browser to /app-auth/complete, which fires the
  // nexus:// deep link so the desktop app can pick up this session.
  let target: URL;
  if (desktop) {
    const handoff = createHandoffCode(db, token, next);
    target = new URL(`/app-auth/complete?code=${encodeURIComponent(handoff)}`, origin);
  } else {
    target = new URL(next, origin);
  }
  writeDb(db);

  const res = NextResponse.redirect(target);
  res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(undefined, secure));
  res.cookies.set(GOOGLE_STATE_COOKIE, "", { ...sessionCookieOptions(0, secure), maxAge: 0 });
  return res;
}
