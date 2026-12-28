import { NextRequest, NextResponse } from "next/server";
import { publicUser } from "@/lib/local/server-client";
import { readDb, writeDb } from "@/lib/local/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function noStore(data: Record<string, unknown>, status = 200) {
  const res = NextResponse.json(data, { status });
  res.headers.set("Cache-Control", "no-store");
  return res;
}

async function handle(code: string | null) {
  if (!code) return noStore({ error: "Missing sign-in code." }, 400);

  const db = readDb();
  const now = Date.now();
  const link = (db.desktop_links ?? []).find(
    (l) =>
      l.code === code &&
      !l.used &&
      new Date(l.expires_at as string).getTime() > now
  );
  if (!link) {
    return noStore({ error: "This sign-in link is invalid or has expired. Start sign-in again from the app." }, 400);
  }

  const session = db.sessions.find((s) => s.token === link.session_token);
  if (!session || new Date(session.expires_at as string).getTime() < now) {
    link.used = true;
    writeDb(db);
    return noStore({ error: "Your session expired. Start sign-in again from the app." }, 400);
  }

  const user = db.users.find((u) => u.id === session.user_id);
  if (!user) {
    link.used = true;
    writeDb(db);
    return noStore({ error: "Account not found." }, 404);
  }

  link.used = true;
  writeDb(db);

  return noStore({
    token: session.token as string,
    user: publicUser(user),
    next: typeof link.next === "string" ? link.next : "/dashboard"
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
