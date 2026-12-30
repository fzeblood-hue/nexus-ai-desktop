import {
  getModel,
  isModelAvailable,
  isRelayed,
  providerConfigured,
  type ModelDef
} from "./providers/registry";
import { streamModel } from "./providers/adapters";
import {
  capabilityConfigHash,
  parseToolProbe,
  PROBE_SYSTEM_PROMPT,
  PROBE_USER_PROMPT
} from "./capabilities";

/** Which access path is live for this model right now. */
export function accessKind(m: ModelDef): string {
  if (m.provider === "ollama" || m.local) return "local";
  if (m.provider === "free") return "free-relay";
  if (providerConfigured(m.envKey)) return m.freeTier ? "free-tier-key" : "key";
  if (isRelayed(m)) return "relay";
  return "none";
}

export function modelConfigHash(m: ModelDef): string {
  // Desktop availability is tracked on the report (desktopVerified), not the
  // hash — otherwise opening the web app would invalidate desktop-verified
  // caches on every visit.
  return capabilityConfigHash({
    modelId: m.id,
    provider: m.provider,
    declared: m.capabilities,
    access: accessKind(m),
    desktopVersion: null
  });
}

export interface ProbeOutcome {
  ok: boolean;
  gotText: boolean;
  detail: string;
  modelId: string;
  /** The provider call itself failed (network/auth/HTTP), not a wrong reply. */
  providerError?: boolean;
}

/**
 * Live, controlled tool-use probe. Sends the same `nexus-tool` protocol the
 * chat uses and requires a well-formed call with the exact expected argument.
 */
export async function probeModelToolCall(m: ModelDef): Promise<ProbeOutcome> {
  if (!isModelAvailable(m)) {
    return {
      ok: false,
      gotText: false,
      detail: "Provider or access method is not configured on this server.",
      modelId: m.id
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  let text = "";
  let error: string | null = null;
  try {
    for await (const chunk of streamModel({
      model: m.id,
      system: PROBE_SYSTEM_PROMPT,
      messages: [{ role: "user", content: PROBE_USER_PROMPT }],
      temperature: 0,
      maxTokens: 400,
      signal: controller.signal
    })) {
      if (chunk.type === "text") text += chunk.text;
      else if (chunk.type === "error") {
        error = chunk.message;
        break;
      }
      if (text.length > 12000) break;
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    error = /abort/i.test(msg) ? "Probe timed out after 60 seconds." : msg;
  } finally {
    clearTimeout(timer);
  }
  const gotText = text.trim().length > 0;
  if (error && !gotText) {
    return { ok: false, gotText: false, detail: error, modelId: m.id, providerError: true };
  }
  const parsed = parseToolProbe(text);
  if (parsed.ok) {
    return { ok: true, gotText: true, detail: "Valid nexus-tool call with correct arguments.", modelId: m.id };
  }
  const snippet = text.replace(/\s+/g, " ").trim().slice(0, 160);
  return {
    ok: false,
    gotText,
    detail: gotText ? `${parsed.reason}. Reply began: "${snippet}"` : error || "Empty reply from model.",
    modelId: m.id
  };
}

export function normalizeModelId(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 200) return null;
  const def = getModel(raw.trim());
  return def ? def.id : null;
}
