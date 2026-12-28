import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, userFromToken } from "@/lib/local/server-client";
import { createHandoffCode } from "@/lib/local/desktop-auth";
import { readDb, writeDb } from "@/lib/local/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  const user = userFromToken(token);
  if (!user || !token) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  let body: Record<string, unknown> = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const rawNext = typeof body.next === "string" ? body.next : "/dashboard";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/dashboard";

  const db = readDb();
  const code = createHandoffCode(db, token, next);
  writeDb(db);

  const res = NextResponse.json({
    code,
    next,
    deepLink: `nexus://auth?code=${encodeURIComponent(code)}`
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
