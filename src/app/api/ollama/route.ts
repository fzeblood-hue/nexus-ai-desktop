import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { OLLAMA_CATALOG, sanitizeOllamaTag } from "@/lib/providers/registry";
import { deleteServerOllama, getServerOllamaStatus, pullServerOllama } from "@/lib/ollama-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const status = await getServerOllamaStatus();
  return NextResponse.json({ status, catalog: OLLAMA_CATALOG });
}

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
  const action = typeof body.action === "string" ? body.action : "";
  const tag = sanitizeOllamaTag(String(body.tag ?? ""));
  if (!tag) return NextResponse.json({ error: "Invalid Ollama model tag" }, { status: 400 });

  if (action === "delete") {
    const res = await deleteServerOllama(tag);
    if (!res.ok) return NextResponse.json({ error: res.error || "Delete failed" }, { status: 502 });
    return NextResponse.json({ ok: true, status: await getServerOllamaStatus() });
  }

  if (action === "pull") {
    try {
      const upstream = await pullServerOllama(tag, request.signal);
      if (!upstream.ok || !upstream.body) {
        const detail = await upstream.text().catch(() => "");
        return NextResponse.json(
          { error: detail.slice(0, 400) || `Ollama pull failed (HTTP ${upstream.status})` },
          { status: 502 }
        );
      }
      return new Response(upstream.body, {
        headers: {
          "Content-Type": "application/x-ndjson; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "X-Accel-Buffering": "no"
        }
      });
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof Error ? err.message : "Ollama is not reachable." },
        { status: 502 }
      );
    }
  }

  return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
}
