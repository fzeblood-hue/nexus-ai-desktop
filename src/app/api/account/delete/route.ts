import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { sendEmail, mailConfigured } from "@/lib/mail";
import { readDb, writeDb, newId, nowIso } from "@/lib/local/store";

export const dynamic = "force-dynamic";

const TOKEN_TTL_MS = 30 * 60 * 1000; // 30 minutes

function hashToken(token: string) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function siteOrigin(request: NextRequest): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured && !configured.includes("localhost") && request.nextUrl.hostname !== "localhost") {
    return configured.replace(/\/+$/, "");
  }
  return request.nextUrl.origin;
}

/**
 * Step 1 of account deletion: verify the user's identity by email.
 * Does NOT delete anything yet — sends a one-time confirmation link.
 * Only POST /api/account/delete/confirm?token=... performs the deletion.
 */
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (body.confirm !== "DELETE") {
    return NextResponse.json({ error: "Type DELETE to confirm account deletion" }, { status: 400 });
  }

  const email = (user.email || "").trim().toLowerCase();
  if (!email) {
    return NextResponse.json(
      { error: "Your account has no email address on file, so a verification link can't be sent." },
      { status: 400 }
    );
  }

  if (isSupabaseConfigured() && !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    return NextResponse.json(
      { error: "Account deletion is not configured on this server." },
      { status: 503 }
    );
  }

  const token = crypto.randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS).toISOString();

  // Store the request (only the hash of the token is persisted).
  const db = readDb();
  db.delete_requests = (db.delete_requests || []).filter(
    (r) => new Date(String(r.expires_at)).getTime() > Date.now()
  );
  db.delete_requests.push({
    id: newId(),
    user_id: user.id,
    email,
    token_hash: hashToken(token),
    created_at: nowIso(),
    expires_at: expiresAt,
    used_at: null
  });
  writeDb(db);

  const link = `${siteOrigin(request)}/confirm-delete?token=${encodeURIComponent(token)}`;
  const html = `
    <div style="font-family:Inter,Segoe UI,Arial,sans-serif;background:#0b0b12;color:#e7e7ef;padding:32px;border-radius:16px">
      <h2 style="margin:0 0 12px;color:#a78bfa">Confirm account deletion</h2>
      <p style="line-height:1.6">Someone (hopefully you) asked to permanently delete your <b>Nexus AI</b> account
      (<b>${email}</b>). This removes your account, conversations, messages, projects and uploaded files. <b>This cannot be undone.</b></p>
      <p style="margin:24px 0">
        <a href="${link}" style="display:inline-block;background:#7c3aed;color:#fff;text-decoration:none;padding:12px 20px;border-radius:10px;font-weight:600">
          Yes, delete my account
        </a>
      </p>
      <p style="font-size:13px;color:#9a9ab0">This link expires in 30 minutes and can only be used once.
      If you did not request this, ignore this email — your account is completely safe.</p>
      <p style="font-size:12px;color:#6b6b85;word-break:break-all">${link}</p>
    </div>`.trim();

  const result = await sendEmail({
    to: email,
    subject: "Confirm deleting your Nexus AI account",
    text: `Confirm account deletion for ${email}\n\nOpen this link within 30 minutes to permanently delete your Nexus AI account:\n${link}\n\nIf you didn't ask for this, ignore this email — nothing will be deleted.`,
    html
  });

  if (!result.delivered && result.via !== "console") {
    return NextResponse.json(
      { error: `Could not send the verification email: ${result.error || "mail service error"}` },
      { status: 502 }
    );
  }

  return NextResponse.json({
    ok: true,
    pending: true,
    sentTo: email,
    expiresInMinutes: 30,
    mailDelivered: result.delivered,
    mailVia: result.via,
    // Local development convenience: when no mail provider is configured the
    // link is returned so you can still complete the flow. Never set in prod
    // with a configured provider.
    devLink: result.via === "console" ? link : undefined,
    hint: mailConfigured()
      ? undefined
      : "No email provider configured on this server (set RESEND_API_KEY or SMTP_HOST/USER/PASS)."
  });
}
