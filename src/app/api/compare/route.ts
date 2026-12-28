import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { rateLimit } from "@/lib/rate-limit";
import { isValidModel, sanitizeMessages, sanitizeMaxTokens } from "@/lib/validation";
import { getModel, isModelAvailable } from "@/lib/providers/registry";
import { streamModel } from "@/lib/providers/adapters";
import { buildSystemPrompt } from "@/lib/instructions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function collect(
  modelId: string,
  messages: ReturnType<typeof sanitizeMessages>,
  system: string,
  maxTokens?: number
) {
  let text = "";
  let error: string | null = null;
  try {
    for await (const chunk of streamModel({
      model: modelId,
      messages: messages!,
      system,
      maxTokens
    })) {
      if (chunk.type === "text") text += chunk.text;
      else if (chunk.type === "error") error = chunk.message;
    }
  } catch (e) {
    error = e instanceof Error ? e.message : "Request failed";
  }
  return { model: modelId, text, error };
}

export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = rateLimit(`compare:${user.id}`, 10, 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Rate limit exceeded" }, { status: 429 });

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const models = Array.isArray(body.models)
    ? (body.models as unknown[]).filter(isValidModel).slice(0, 4)
    : [];
  if (models.length < 2) {
    return NextResponse.json({ error: "Provide at least two valid models" }, { status: 400 });
  }

  const messages = sanitizeMessages(body.messages);
  if (!messages || messages[messages.length - 1]?.role !== "user") {
    return NextResponse.json({ error: "Invalid messages payload" }, { status: 400 });
  }
  const maxTokens = sanitizeMaxTokens(body.maxTokens);

  // Same system prompt as chat — base builder prompt + the user's custom instructions.
  const { data: instructions } = await supabase
    .from("custom_instructions")
    .select("about_you, response_style, response_length, tone, language")
    .eq("user_id", user.id)
    .maybeSingle();
  const system = buildSystemPrompt(instructions);

  const results = await Promise.all(
    models.map(async (id) => {
      const def = getModel(id)!;
      if (!isModelAvailable(def)) {
        return { model: id, name: def.name, provider: def.provider, text: "", error: "Not configured" };
      }
      const r = await collect(id, messages, system, maxTokens);
      return { ...r, name: def.name, provider: def.provider };
    })
  );

  return NextResponse.json({ results });
}
