import { NextRequest, NextResponse } from "next/server";
import {
  PROVIDERS,
  publicModelList,
  isProviderAvailable,
  isOllamaServerConfigured,
  sanitizeOllamaTag
} from "@/lib/providers/registry";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  // Installed local Ollama tags may be supplied by the desktop app so they show
  // up in the registry list with the same metadata as cloud models.
  const rawTags = request.nextUrl.searchParams.get("ollama") ?? "";
  const tags: string[] = [];
  for (const part of rawTags.split(",").slice(0, 40)) {
    const tag = sanitizeOllamaTag(part);
    if (tag && !tags.includes(tag)) tags.push(tag);
  }

  const providers = PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    docsUrl: p.docsUrl,
    available: isProviderAvailable(p.id),
    ...(p.id === "ollama" ? { serverConfigured: isOllamaServerConfigured() } : {})
  }));

  return NextResponse.json({
    providers,
    models: publicModelList(tags)
  });
}
