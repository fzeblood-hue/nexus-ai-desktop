import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { isAllowedFile, isTextMime, sanitizeFilename, validateFileBytes } from "@/lib/file-validation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_TEXT_PREVIEW = 20_000;

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = rateLimit(`upload:${user.id}`, 20, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid form data" }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }

  const check = isAllowedFile(file.type, file.size);
  if (!check.ok) {
    return NextResponse.json({ error: check.reason }, { status: 400 });
  }

  const conversationId = typeof form.get("conversationId") === "string" ? String(form.get("conversationId")) : null;

  if (conversationId) {
    const { data: convo } = await supabase
      .from("conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!convo) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  // Never trust the browser-supplied MIME — check the real bytes (blocks HTML/SVG
  // or executables disguised as an image/text upload).
  const verified = validateFileBytes(file.type, bytes);
  if (!verified.ok) {
    return NextResponse.json({ error: verified.reason || "Invalid file content" }, { status: 400 });
  }
  const safeName = sanitizeFilename(file.name);
  const path = `${user.id}/${crypto.randomUUID()}-${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from("uploads")
    .upload(path, bytes, { contentType: file.type, upsert: false });

  if (uploadError) {
    return NextResponse.json({ error: "Upload failed" }, { status: 500 });
  }

  const { data: row, error: dbError } = await supabase
    .from("uploaded_files")
    .insert({
      user_id: user.id,
      conversation_id: conversationId,
      filename: file.name.slice(0, 200),
      mime_type: file.type,
      size_bytes: file.size,
      storage_path: path
    })
    .select("*")
    .single();

  if (dbError || !row) {
    await supabase.storage.from("uploads").remove([path]);
    return NextResponse.json({ error: "Failed to record upload" }, { status: 500 });
  }

  let extractedText: string | null = null;
  if (isTextMime(file.type)) {
    extractedText = bytes.toString("utf-8").slice(0, MAX_TEXT_PREVIEW);
  }

  const dataUrl = file.type.startsWith("image/")
    ? `data:${file.type};base64,${bytes.toString("base64")}`
    : null;

  return NextResponse.json({ file: row, text: extractedText, dataUrl });
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("uploaded_files")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (error) return NextResponse.json({ error: "Failed to load files" }, { status: 500 });
  return NextResponse.json({ files: data });
}
