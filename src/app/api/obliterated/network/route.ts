import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

/** Masks an IP for display: 203.0.113.42 → 203.0.•••.••• */
function maskIp(ip: string | null | undefined): string {
  if (!ip) return "—";
  if (ip.includes(":")) {
    const parts = ip.split(":");
    return `${parts.slice(0, 3).join(":")}:••••`;
  }
  const parts = ip.split(".");
  if (parts.length === 4) return `${parts[0]}.${parts[1]}.•••.•••`;
  return "••••";
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const proxyUrl =
    process.env.NEXUS_PROXY_URL ||
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    "";
  const proxyConfigured = proxyUrl.trim().length > 0;

  const started = Date.now();
  let exitIp: string | null = null;
  let region = "Unknown";
  let ok = false;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch("https://ipwho.is/?fields=ip,city,country,connection", {
        signal: controller.signal,
        cache: "no-store"
      });
      if (res.ok) {
        const json = (await res.json()) as {
          success?: boolean;
          ip?: string;
          city?: string;
          country?: string;
        };
        if (json.success !== false && typeof json.ip === "string") {
          exitIp = json.ip;
          region = [json.city, json.country].filter(Boolean).join(", ") || "Unknown";
          ok = true;
        }
      }
    } finally {
      clearTimeout(timer);
    }
  } catch {
    ok = false;
  }

  const latencyMs = Date.now() - started;

  return NextResponse.json({
    ok,
    proxyConfigured,
    // "Shield" = traffic egresses through a configured proxy. Reported truthfully.
    shielded: proxyConfigured,
    exitIpMasked: maskIp(exitIp),
    region,
    latencyMs,
    checkedAt: new Date().toISOString()
  });
}
