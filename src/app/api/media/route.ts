import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { titleFromMessage } from "@/lib/utils";
import { generateMedia } from "@/lib/media";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_PROMPT = 1200;
const MAX_FRAMES = 6;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? Math.floor(value) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export async function POST(request: NextRequest) {
  // 1. Authenticate
  const supabase = await createClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // 2. Rate limit (generation is heavier than chat)
  const rl = rateLimit(`media:${user.id}`, 12, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Wait a moment before generating again." },
      { status: 429, headers: { "Retry-After": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } }
    );
  }

  // 3. Validate body
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return NextResponse.json({ error: "A prompt is required" }, { status: 400 });
  }
  if (prompt.length > MAX_PROMPT) {
    return NextResponse.json({ error: `Prompt too long (max ${MAX_PROMPT} characters)` }, { status: 400 });
  }

  const kind = body.kind === "video" ? "video" : "image";
  const context = typeof body.context === "string" ? body.context : "";
  const enhance = body.enhance !== false;
  const attachToLast = body.attachToLast === true;

  // 4. Dimensions — 16:9 for video, square/landscape for stills
  const defaultW = kind === "video" ? 896 : 1024;
  const defaultH = kind === "video" ? 504 : 1024;
  const width = clampInt(body.width, 256, 1280, defaultW);
  const height = clampInt(body.height, 256, 1280, defaultH);

  // Video = keyframes the browser animates into a WebM clip. Three frames give
  // a real establishing → medium → close-up sequence; stills are always 1.
  const frames = kind === "video" ? clampInt(body.count, 1, MAX_FRAMES, 3) : 1;
  const seedBase = clampInt(body.seed, 0, 1_000_000, Math.floor(Math.random() * 1_000_000));

  // 5. Direct the prompt with a frontier-class relay model, then paint frames.
  let generated;
  try {
    generated = await generateMedia({
      prompt,
      kind,
      width,
      height,
      count: frames,
      seed: seedBase,
      context,
      enhance
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Generation failed" },
      { status: 502 }
    );
  }
  const images = generated.images;

  // 6. Persist to the conversation (server derives user_id)
  let conversationId: string | undefined;
  try {
    if (typeof body.conversationId === "string" && body.conversationId.length > 0) {
      const { data: convo } = await supabase
        .from("conversations")
        .select("id")
        .eq("id", body.conversationId)
        .eq("user_id", user.id)
        .maybeSingle();
      if (convo) conversationId = convo.id;
    }

    if (attachToLast && conversationId) {
      // Chat tool path: attach the generated images onto the latest assistant
      // reply (the one that asked for the image) instead of adding new rows.
      const { data: lastAssistant } = await supabase
        .from("messages")
        .select("id, attachments")
        .eq("conversation_id", conversationId)
        .eq("user_id", user.id)
        .eq("role", "assistant")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastAssistant) {
        const existing = Array.isArray((lastAssistant as { attachments?: unknown }).attachments)
          ? ((lastAssistant as { attachments?: unknown[] }).attachments as unknown[])
          : [];
        const attachments = [
          ...existing,
          ...images.map((src) => ({ type: "image", src }))
        ];
        await supabase
          .from("messages")
          .update({ attachments })
          .eq("id", (lastAssistant as { id: string }).id)
          .eq("user_id", user.id);
        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", conversationId)
          .eq("user_id", user.id);
      }
    } else {
      if (!conversationId) {
        const { data: created } = await supabase
          .from("conversations")
          .insert({
            user_id: user.id,
            title: titleFromMessage(prompt),
            model_id: "nexus-media",
            provider: "media"
          })
          .select("id")
          .single();
        if (created) conversationId = created.id;
      }

      if (conversationId) {
        await supabase.from("messages").insert({
          conversation_id: conversationId,
          user_id: user.id,
          role: "user",
          content: kind === "video" ? `[Video] ${prompt}` : `[Image] ${prompt}`
        });
        await supabase.from("messages").insert({
          conversation_id: conversationId,
          user_id: user.id,
          role: "assistant",
          content:
            kind === "video"
              ? `Generated a ${frames}-frame motion clip for: **${prompt}**`
              : `Generated image for: **${prompt}**`,
          model_id: "nexus-media",
          provider: "media",
          ...(kind === "image"
            ? { attachments: images.map((src) => ({ type: "image", src })) }
            : {})
        });
        await supabase
          .from("conversations")
          .update({ updated_at: new Date().toISOString() })
          .eq("id", conversationId)
          .eq("user_id", user.id);
      }
    }
  } catch {
    // Persistence failure shouldn't discard a generated asset.
  }

  return NextResponse.json({
    kind,
    prompt,
    enhancedPrompt: generated.finalPrompt,
    enhanced: generated.enhanced,
    provider: generated.provider,
    width,
    height,
    seed: seedBase,
    images,
    conversationId: conversationId ?? null
  });
}
