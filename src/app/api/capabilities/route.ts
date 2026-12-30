import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { MODELS, getModel, isModelAvailable, isOllamaServerConfigured } from "@/lib/providers/registry";
import {
  buildCapabilityReport,
  untestedReport,
  type CapabilityReport
} from "@/lib/capabilities";
import { modelConfigHash, normalizeModelId, probeModelToolCall } from "@/lib/capability-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const TABLE = "model_capability_checks";

interface CacheRow {
  model_id: string;
  status: string;
  report: unknown;
  config_hash: string;
  tested_at: string | null;
  updated_at?: string | null;
}

function parseReport(raw: unknown): CapabilityReport | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw) as CapabilityReport;
    } catch {
      return null;
    }
  }
  if (typeof raw === "object") return raw as CapabilityReport;
  return null;
}

function desktopFrom(body: Record<string, unknown>): { verified: boolean; detail?: string } | null {
  const d = body.desktop;
  if (!d || typeof d !== "object") return null;
  const obj = d as Record<string, unknown>;
  if (typeof obj.verified !== "boolean") return null;
  return {
    verified: obj.verified,
    detail: typeof obj.detail === "string" ? obj.detail.slice(0, 600) : undefined
  };
}

export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: rows } = await supabase
    .from(TABLE)
    .select("model_id, status, report, config_hash, tested_at, updated_at")
    .eq("user_id", user.id);

  const byId = new Map<string, CacheRow>();
  for (const r of (rows ?? []) as CacheRow[]) if (r?.model_id) byId.set(r.model_id, r);

  const reports: CapabilityReport[] = [];
  for (const m of MODELS) {
    if (m.provider === "ollama" || m.local) continue;
    const available = isModelAvailable(m);
    const hash = modelConfigHash(m);
    const row = byId.get(m.id);
    const cached = row ? parseReport(row.report) : null;
    if (cached) {
      const fresh = row!.config_hash === hash;
      reports.push({
        ...cached,
        configHash: hash,
        fromCache: true,
        stale: !fresh,
        // Availability can change without a cached probe (e.g. a key was removed).
        ...(available ? {} : { status: "unsupported", label: "RED — UNSUPPORTED OR FAILED", color: "red" })
      });
    } else {
      reports.push(
        untestedReport({
          modelId: m.id,
          available,
          declared: m.capabilities,
          configHash: hash
        })
      );
    }
  }

  return NextResponse.json({ reports, generatedAt: new Date().toISOString() });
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

  const action = typeof body.action === "string" ? body.action : "verify";
  const modelId = normalizeModelId(body.modelId);
  if (!modelId) return NextResponse.json({ error: "Unknown model" }, { status: 400 });
  const def = getModel(modelId)!;
  const hash = modelConfigHash(def);

  const { data: existingRow } = await supabase
    .from(TABLE)
    .select("model_id, report, config_hash, tested_at")
    .eq("user_id", user.id)
    .eq("model_id", modelId)
    .maybeSingle();
  const existing = existingRow ? parseReport((existingRow as CacheRow).report) : null;

  const save = async (report: CapabilityReport, testedAt: string) => {
    await supabase.from(TABLE).upsert(
      {
        user_id: user.id,
        model_id: modelId,
        status: report.status,
        report,
        config_hash: hash,
        tested_at: testedAt,
        updated_at: new Date().toISOString()
      },
      { onConflict: "user_id,model_id" }
    );
  };

  if (action === "verify") {
    const now = new Date().toISOString();
    if (def.provider === "ollama" || def.local) {
      if (!isOllamaServerConfigured()) {
        const report = buildCapabilityReport({
          modelId,
          available: false,
          declared: def.capabilities,
          configHash: hash,
          gotText: false,
          toolProtocolVerified: false,
          probeError: "Local Ollama models are verified from the Nexus desktop app (or a server with OLLAMA_BASE_URL).",
          lastTestedAt: now
        });
        await save(report, now);
        return NextResponse.json({ report });
      }
    }
    if (!isModelAvailable(def) && !(def.provider === "ollama" && isOllamaServerConfigured())) {
      const report = buildCapabilityReport({
        modelId,
        available: false,
        declared: def.capabilities,
        configHash: hash,
        gotText: false,
        toolProtocolVerified: false,
        lastTestedAt: now
      });
      await save(report, now);
      return NextResponse.json({ report });
    }

    const probe = await probeModelToolCall(def);
    const incomingDesktop = desktopFrom(body);
    const carriedDesktop =
      existing?.desktopVerified && existing.configHash === hash
        ? { verified: true, detail: existing.desktopDetail }
        : existing?.desktopVerified
          ? { verified: true, detail: existing.desktopDetail }
          : null;
    const report = buildCapabilityReport({
      modelId,
      available: true,
      declared: def.capabilities,
      configHash: hash,
      gotText: probe.gotText,
      toolProtocolVerified: probe.providerError ? false : probe.ok,
      probeError: probe.providerError ? probe.detail : null,
      probeDetail: probe.detail,
      desktop: incomingDesktop ?? carriedDesktop,
      lastTestedAt: now
    });
    await save(report, now);
    return NextResponse.json({ report });
  }

  if (action === "report") {
    const desktop = desktopFrom(body);
    if (!desktop) return NextResponse.json({ error: "desktop.verified is required" }, { status: 400 });
    if (!existing || !existing.toolProtocolVerified || !existing.providerSupport) {
      return NextResponse.json(
        {
          error: "The model has not passed the live tool-call probe yet — run the model test first.",
          report: existing
        },
        { status: 409 }
      );
    }
    const now = new Date().toISOString();
    const report = buildCapabilityReport({
      modelId,
      available: true,
      declared: def.capabilities,
      configHash: hash,
      gotText: true,
      toolProtocolVerified: true,
      probeDetail: existing.testDetail,
      desktop,
      lastTestedAt: existing.lastTestedAt ?? now
    });
    await save(report, existing.lastTestedAt ?? now);
    return NextResponse.json({ report });
  }

  if (action === "client_verify") {
    // Local Ollama models run on the user's machine, so the desktop app
    // performs the probe itself and reports the measured result here.
    if (!(def.provider === "ollama" || def.local)) {
      return NextResponse.json({ error: "client_verify is only for local Ollama models" }, { status: 400 });
    }
    const cp = (body.clientProbe && typeof body.clientProbe === "object" ? body.clientProbe : {}) as Record<string, unknown>;
    const toolOk = cp.toolProtocolVerified === true;
    const gotText = cp.gotText === true;
    const detail = typeof cp.detail === "string" ? cp.detail.slice(0, 600) : toolOk ? "Local model emitted a valid tool call." : "Local model did not emit a valid tool call.";
    const probeFailed = cp.probeFailed === true;
    const desktop = desktopFrom(body);
    const now = new Date().toISOString();
    const report = buildCapabilityReport({
      modelId,
      available: !probeFailed,
      declared: def.capabilities,
      configHash: hash,
      gotText,
      toolProtocolVerified: toolOk,
      probeError: probeFailed ? detail : null,
      probeDetail: detail,
      desktop: desktop ?? { verified: false, detail: "Desktop execution test not run." },
      lastTestedAt: now
    });
    await save(report, now);
    return NextResponse.json({ report });
  }

  return NextResponse.json({ error: `Unknown action: ${action}` }, { status: 400 });
}
