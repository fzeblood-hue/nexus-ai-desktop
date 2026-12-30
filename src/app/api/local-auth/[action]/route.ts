import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import crypto from "node:crypto";
import {
  GOOGLE_PREFILL_COOKIE,
  GOOGLE_STATE_COOKIE,
  GOOGLE_STATE_TTL_SECONDS,
  getGoogleConfig,
  googleAuthorizeUrl,
  googleRedirectUri
} from "@/lib/local/google-oauth";
import {
  SESSION_COOKIE,
  createSession,
  hashPassword,
  publicUser,
  requestIsHttps,
  sessionCookieOptions,
  userFromToken,
  verifyPassword
} from "@/lib/local/server-client";
import { readDb, writeDb, newId, nowIso, type LocalDb } from "@/lib/local/store";
import { rateLimit } from "@/lib/rate-limit";
import { publicOrigin } from "@/lib/local/request-origin";
import {
  normalizeEmail,
  isValidEmail,
  normalizeName,
  capPassword,
  MIN_PASSWORD_LENGTH
} from "@/lib/sanitize";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Params = { params: Promise<{ action: string }> };

function clientIp(request: NextRequest): string {
  return (
    request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

function tooMany(request: NextRequest): NextResponse | null {
  const rl = rateLimit(`local-auth:${clientIp(request)}`, 30, 60_000);
  if (rl.allowed) return null;
  return noStore(request, { error: "Too many attempts. Wait a minute and try again." }, 429);
}

function noStore(
  request: NextRequest,
  data: Record<string, unknown>,
  status = 200,
  cookie?: { value: string; maxAge?: number } | "clear"
) {
  const res = NextResponse.json(data, { status });
  res.headers.set("Cache-Control", "no-store");
  const secure = requestIsHttps(request);
  if (cookie === "clear") {
    res.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions(0, secure), maxAge: 0 });
  } else if (cookie) {
    res.cookies.set(SESSION_COOKIE, cookie.value, sessionCookieOptions(cookie.maxAge, secure));
  }
  return res;
}

function ensureProfile(db: LocalDb, userId: string, email: string, fullName: string) {
  if (!db.profiles.some((p) => p.id === userId)) {
    db.profiles.push({
      id: userId,
      email,
      full_name: fullName,
      avatar_url: null,
      created_at: nowIso(),
      updated_at: nowIso()
    });
  }
}

export async function GET(request: NextRequest, { params }: Params) {
  const { action } = await params;

  if (action === "google") {
    // Behind a TLS proxy nextUrl.origin is the internal bind address
    // (https://localhost:10000 on Render) — derive the public origin instead,
    // or Google rejects the OAuth redirect_uri.
    const origin = publicOrigin(request);
    const cfg = getGoogleConfig();
    if (!cfg) {
      const url = new URL("/login", origin);
      url.searchParams.set(
        "error",
        "Google sign-in is not configured. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local, add the redirect URI shown in the setup notes to your Google Cloud OAuth client, then restart the server."
      );
      return NextResponse.redirect(url);
    }

    const rawNext = request.nextUrl.searchParams.get("next") || "/dashboard";
    const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/dashboard";
    const desktop = request.nextUrl.searchParams.get("desktop") === "1";
    const prefill = request.nextUrl.searchParams.get("prefill") === "1";
    const state = crypto.randomBytes(24).toString("base64url");
    const stateCookie = Buffer.from(JSON.stringify({ state, next, desktop, prefill }), "utf-8").toString("base64url");
    const res = NextResponse.redirect(googleAuthorizeUrl(cfg, googleRedirectUri(origin), state));
    res.cookies.set(GOOGLE_STATE_COOKIE, stateCookie, {
      httpOnly: true,
      sameSite: "lax",
      // Follow the real protocol, not NODE_ENV: `next start` on http://localhost
      // would otherwise set a Secure cookie the browser drops, and every
      // Google callback would fail with "state mismatch".
      secure: requestIsHttps(request),
      path: "/",
      maxAge: GOOGLE_STATE_TTL_SECONDS
    });
    return res;
  }

  // One-shot profile handoff from the Google prefill flow (register form autofill).
  if (action === "prefill") {
    const prefillRaw = request.cookies.get(GOOGLE_PREFILL_COOKIE)?.value;
    let profile: { name?: string; email?: string; picture?: string } | null = null;
    if (prefillRaw) {
      try {
        profile = JSON.parse(Buffer.from(prefillRaw, "base64url").toString("utf-8")) as {
          name?: string;
          email?: string;
          picture?: string;
        };
      } catch {
        profile = null;
      }
    }
    const res = NextResponse.json(
      profile
        ? { ok: true, name: profile.name ?? "", email: profile.email ?? "", picture: profile.picture ?? "" }
        : { ok: false },
      { status: 200 }
    );
    res.headers.set("Cache-Control", "no-store");
    const secure = requestIsHttps(request);
    res.cookies.set(GOOGLE_PREFILL_COOKIE, "", {
      ...sessionCookieOptions(0, secure),
      maxAge: 0
    });
    return res;
  }

  if (action !== "user") return noStore(request, { error: "Not found" }, 404);

  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  const user = userFromToken(token);
  return noStore(request, { user: user ? publicUser(user) : null });
}

export async function POST(request: NextRequest, { params }: Params) {
  const { action } = await params;

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const limited = tooMany(request);
  if (limited) return limited;

  if (action === "login") {
    const email = normalizeEmail(body.email);
    const password = capPassword(body.password);
    if (!email || !password) return noStore(request, { error: "Email and password are required." }, 400);

    const db = readDb();
    const user = db.users.find((u) => (u.email as string) === email);
    if (!user || typeof user.password_hash !== "string" || !verifyPassword(password, user.password_hash)) {
      return noStore(request, { error: "Invalid email or password." }, 401);
    }
    user.last_sign_in_at = nowIso();
    const token = createSession(db, user.id as string);
    writeDb(db);
    return noStore(request, { user: publicUser(user), token }, 200, { value: token });
  }

  if (action === "register") {
    const email = normalizeEmail(body.email);
    const password = capPassword(body.password);
    const fullName = normalizeName(body.fullName);
    const ageConfirmed = body.ageConfirmed === true;

    if (!ageConfirmed) {
      return noStore(
        request,
        { error: "You must confirm you are at least 13 years old (16 in the EEA/UK)." },
        400
      );
    }
    if (!isValidEmail(email)) return noStore(request, { error: "Enter a valid email address." }, 400);
    if (password.length < MIN_PASSWORD_LENGTH) {
      return noStore(request, { error: "Password must be at least 8 characters." }, 400);
    }

    const db = readDb();
    if (db.users.some((u) => (u.email as string) === email)) {
      return noStore(request, { error: "An account with this email already exists." }, 409);
    }

    const id = newId();
    const user = {
      id,
      email,
      password_hash: hashPassword(password),
      full_name: fullName,
      user_metadata: {
        full_name: fullName,
        age_confirmed: true,
        age_confirmed_at: nowIso(),
        terms_accepted_at: nowIso()
      },
      created_at: nowIso(),
      last_sign_in_at: nowIso()
    };
    db.users.push(user);
    ensureProfile(db, id, email, fullName);
    const token = createSession(db, id);
    writeDb(db);
    return noStore(request, { user: publicUser(user), token }, 200, { value: token });
  }

  if (action === "logout") {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    const scope = typeof body.scope === "string" ? body.scope : "local";
    const db = readDb();

    if (scope === "others") {
      const current = token ? db.sessions.find((s) => s.token === token) : undefined;
      if (current) db.sessions = db.sessions.filter((s) => s.user_id !== current.user_id || s.token === token);
      writeDb(db);
      return noStore(request, { ok: true });
    }

    if (token) {
      db.sessions = db.sessions.filter((s) => s.token !== token);
      writeDb(db);
    }
    return noStore(request, { ok: true }, 200, "clear");
  }

  if (action === "update") {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE)?.value;
    const current = userFromToken(token);
    if (!current) return noStore(request, { error: "Not signed in." }, 401);

    const password = typeof body.password === "string" ? capPassword(body.password) : undefined;
    const data = typeof body.data === "object" && body.data !== null ? (body.data as Record<string, unknown>) : undefined;

    if (password !== undefined && password.length < MIN_PASSWORD_LENGTH) {
      return noStore(request, { error: "Password must be at least 8 characters." }, 400);
    }

    const db = readDb();
    const idx = db.users.findIndex((u) => u.id === current.id);
    if (idx < 0) return noStore(request, { error: "Not signed in." }, 401);

    if (password !== undefined) db.users[idx].password_hash = hashPassword(password);
    if (data) {
      // Only known profile fields may be written — never merge arbitrary keys
      // the client sends into the user record.
      const safeData: Record<string, unknown> = {};
      if (typeof data.full_name === "string") safeData.full_name = normalizeName(data.full_name);
      if (Object.keys(safeData).length > 0) {
        const meta = { ...((db.users[idx].user_metadata as Record<string, unknown> | undefined) ?? {}), ...safeData };
        db.users[idx].user_metadata = meta;
        if (typeof safeData.full_name === "string") {
          db.users[idx].full_name = safeData.full_name;
          const pIdx = db.profiles.findIndex((p) => p.id === current.id);
          if (pIdx >= 0) {
            db.profiles[pIdx].full_name = safeData.full_name;
            db.profiles[pIdx].updated_at = nowIso();
          }
        }
      }
    }
    writeDb(db);
    return noStore(request, { user: publicUser(db.users[idx]) });
  }

  return noStore(request, { error: "Unknown action" }, 404);
}
