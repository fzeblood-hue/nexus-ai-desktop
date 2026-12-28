import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { MODELS } from "@/lib/providers/registry";
import { getModel, isValidModel } from "@/lib/validation";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data, error } = await supabase
    .from("favorite_models")
    .select("id, model_id, provider, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false });

  if (error) return NextResponse.json({ error: "Failed to load favorites" }, { status: 500 });
  return NextResponse.json({ favorites: data ?? [] });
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

  // Bulk: favorite every registered model in one round-trip. Skips duplicates via unique (user_id, model_id).
  if (body.all === true) {
    const rows = MODELS.map((m) => ({ user_id: user.id, model_id: m.id, provider: m.provider }));
    const { data: allData, error: allError } = await supabase
      .from("favorite_models")
      .upsert(rows, { onConflict: "user_id,model_id" })
      .select("id, model_id, provider, created_at");
    if (allError) return NextResponse.json({ error: "Failed to add favorites" }, { status: 500 });
    return NextResponse.json({ favorites: allData ?? [] });
  }

  if (!isValidModel(body.model_id)) {
    return NextResponse.json({ error: "Unknown model" }, { status: 400 });
  }
  const def = getModel(body.model_id)!;

  const { data, error } = await supabase
    .from("favorite_models")
    .upsert(
      { user_id: user.id, model_id: def.id, provider: def.provider },
      { onConflict: "user_id,model_id" }
    )
    .select("id, model_id, provider, created_at")
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Failed to add favorite" }, { status: 500 });
  }
  return NextResponse.json({ favorite: data });
}

export async function DELETE(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const modelId = request.nextUrl.searchParams.get("model_id");
  if (!modelId) return NextResponse.json({ error: "model_id is required" }, { status: 400 });

  const { error } = await supabase
    .from("favorite_models")
    .delete()
    .eq("user_id", user.id)
    .eq("model_id", modelId);

  if (error) return NextResponse.json({ error: "Failed to remove favorite" }, { status: 500 });
  return NextResponse.json({ ok: true });
}
