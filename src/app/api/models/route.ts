import { NextResponse } from "next/server";
import { PROVIDERS, publicModelList, isProviderAvailable } from "@/lib/providers/registry";

export const dynamic = "force-dynamic";

export async function GET() {
  const providers = PROVIDERS.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    docsUrl: p.docsUrl,
    available: isProviderAvailable(p.id)
  }));

  return NextResponse.json({
    providers,
    models: publicModelList()
  });
}
