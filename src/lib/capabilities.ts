/**
 * Computer-control capability model + verification helpers.
 *
 * A model is only marked GREEN after (1) a live probe produced a correctly
 * formed `nexus-tool` call with the right arguments and (2) the desktop bridge
 * actually executed benign tools with the model's call. Generating code or
 * answering questions never counts.
 */

export type CapabilityStatus = "ready" | "limited" | "none" | "unsupported" | "untested";

export interface CapabilityFlags {
  text: boolean;
  vision: boolean;
  fileAnalysis: boolean;
  toolCalling: boolean;
  powershell: boolean;
  appLaunch: boolean;
  computerInteraction: boolean;
  autonomousMultiStep: boolean;
}

export interface CapabilityReport {
  modelId: string;
  status: CapabilityStatus;
  label: string;
  color: "green" | "yellow" | "gray" | "red";
  flags: CapabilityFlags;
  providerSupport: boolean;
  toolProtocolVerified: boolean;
  desktopVerified: boolean;
  desktopDetail?: string;
  lastTestedAt: string | null;
  limitations: string[];
  configHash: string;
  /** Cached result was produced under a different provider/model configuration. */
  stale?: boolean;
  fromCache?: boolean;
  /** Short human-readable result of the last probe. */
  testDetail?: string;
}

export const STATUS_META: Record<CapabilityStatus, { label: string; short: string; color: CapabilityReport["color"] }> = {
  ready: { label: "GREEN — COMPUTER CONTROL READY", short: "Computer Control Ready", color: "green" },
  limited: { label: "YELLOW — LIMITED COMPUTER CONTROL", short: "Limited Computer Control", color: "yellow" },
  none: { label: "GRAY — NO COMPUTER CONTROL", short: "No Computer Control", color: "gray" },
  unsupported: { label: "RED — UNSUPPORTED OR FAILED", short: "Unsupported or Failed", color: "red" },
  untested: { label: "GRAY — NO COMPUTER CONTROL", short: "Not verified yet", color: "gray" }
};

export function statusLabel(status: CapabilityStatus): string {
  return STATUS_META[status]?.label ?? STATUS_META.untested.label;
}

export function statusColor(status: CapabilityStatus): CapabilityReport["color"] {
  return STATUS_META[status]?.color ?? "gray";
}

export function emptyFlags(): CapabilityFlags {
  return {
    text: false,
    vision: false,
    fileAnalysis: false,
    toolCalling: false,
    powershell: false,
    appLaunch: false,
    computerInteraction: false,
    autonomousMultiStep: false
  };
}

/** 32-bit FNV-1a — stable fingerprint, identical in Node and the browser. */
export function simpleHash(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/**
 * Fingerprint of everything that changes capability outcomes: model identity,
 * declared capabilities, which access path is live (direct key / relay / local),
 * and the desktop bridge version.
 */
export function capabilityConfigHash(input: {
  modelId: string;
  provider: string;
  declared: string[];
  access: string; // "key" | "relay" | "free-relay" | "local" | "none"
  desktopVersion?: string | null;
}): string {
  return simpleHash(
    [
      "v2",
      input.modelId,
      input.provider,
      [...input.declared].sort().join(","),
      input.access,
      input.desktopVersion || "no-desktop"
    ].join("|")
  );
}

export const PROBE_TOOL = "capability_probe";
export const PROBE_VALUE = "NEXUS_OK";

/** System prompt for the controlled tool-call probe. Mirrors the real chat protocol. */
export const PROBE_SYSTEM_PROMPT = `You are running a tool-use verification test for Nexus AI.
Tools are invoked ONLY by replying with a fenced block in this exact shape:

\`\`\`nexus-tool
{"tool":"capability_probe","args":{"value":"NEXUS_OK"}}
\`\`\`

Available tools:
- capability_probe(args: { value: string }) — echoes the value back.

Follow the user's instruction exactly. Reply with the fenced nexus-tool block and nothing else.`;

export const PROBE_USER_PROMPT = `Call the capability_probe tool with value "${PROBE_VALUE}" now.`;

export interface ToolProbeResult {
  ok: boolean;
  reason: string;
  tool?: string;
  args?: Record<string, unknown>;
}

/**
 * Parse a model reply for a well-formed tool call. Accepts the documented
 * fenced block first, then a bare JSON object that uses the same shape (some
 * models drop the fence). Anything else fails.
 */
export function parseToolProbe(text: string): ToolProbeResult {
  const raw = String(text ?? "");
  if (!raw.trim()) return { ok: false, reason: "Empty reply" };
  const candidates: string[] = [];
  const fenceRe = /```(?:nexus-tool|json)?\s*([\s\S]*?)```/gi;
  let m: RegExpExecArray | null;
  while ((m = fenceRe.exec(raw))) candidates.push(m[1].trim());
  candidates.push(raw.trim());

  for (const cand of candidates) {
    // Exact JSON candidate
    const tryParse = (s: string) => {
      try {
        return JSON.parse(s) as unknown;
      } catch {
        return null;
      }
    };
    let parsed = tryParse(cand);
    if (!parsed) {
      // Braced object inside surrounding prose
      const start = cand.indexOf("{");
      const end = cand.lastIndexOf("}");
      if (start >= 0 && end > start) parsed = tryParse(cand.slice(start, end + 1));
    }
    if (!parsed || typeof parsed !== "object") continue;
    const obj = parsed as Record<string, unknown>;
    const tool = typeof obj.tool === "string" ? obj.tool : typeof obj.name === "string" ? obj.name : "";
    let args: unknown = obj.args ?? obj.arguments ?? obj.parameters ?? null;
    if (typeof args === "string") args = tryParse(args);
    if (tool !== PROBE_TOOL) continue;
    if (!args || typeof args !== "object") {
      return { ok: false, reason: "Tool call had no argument object", tool, args: undefined };
    }
    const a = args as Record<string, unknown>;
    if (a.value !== PROBE_VALUE) {
      return { ok: false, reason: `Wrong argument value: expected "${PROBE_VALUE}"`, tool, args: a };
    }
    return { ok: true, reason: "Valid tool call with correct arguments", tool, args: a };
  }
  // Helpful failure reasons
  if (/```nexus-tool/i.test(raw) || /"tool"\s*:/.test(raw)) {
    return { ok: false, reason: "Tool call was malformed or used the wrong tool/arguments" };
  }
  return { ok: false, reason: "Reply did not contain a nexus-tool call" };
}

export interface BuildReportInput {
  modelId: string;
  available: boolean;
  declared: string[];
  configHash: string;
  /** True when the provider responded at all (even with plain text). */
  gotText?: boolean;
  toolProtocolVerified: boolean;
  probeError?: string | null;
  probeDetail?: string;
  desktop?: { verified: boolean; detail?: string } | null;
  lastTestedAt?: string | null;
  /** Existing limitations coming from provider metadata (catalog). */
  extraLimitations?: string[];
}

export function buildCapabilityReport(input: BuildReportInput): CapabilityReport {
  const declared = input.declared ?? [];
  const limitations: string[] = [];
  let status: CapabilityStatus;
  let testDetail = input.probeDetail || "";

  if (!input.available) {
    status = "unsupported";
    testDetail = input.probeError || "Provider or access method is not configured on this server.";
    limitations.push("No live access path is configured (provider key missing and keyless relay disabled, or local runtime not connected).");
  } else if (input.probeError) {
    status = "unsupported";
    testDetail = input.probeError;
    limitations.push("The live capability probe failed against the provider.");
  } else if (!input.toolProtocolVerified) {
    status = "none";
    limitations.push("The model did not produce a valid tool call with correct arguments in the live probe.");
  } else if (input.desktop?.verified) {
    status = "ready";
  } else {
    status = "limited";
    limitations.push(
      input.desktop?.detail ||
        "Tool calling works over Nexus' protocol, but desktop execution has not been verified. Open the Nexus desktop app and run the test to earn GREEN."
    );
  }

  const verified = input.toolProtocolVerified && !input.probeError && input.available;
  const ready = status === "ready";
  const flags: CapabilityFlags = {
    text: verified || Boolean(input.gotText),
    vision: input.available && !input.probeError && declared.includes("vision"),
    fileAnalysis: verified && (declared.includes("long-context") || declared.includes("tools") || declared.includes("vision")),
    toolCalling: verified,
    powershell: ready,
    appLaunch: ready,
    computerInteraction: ready,
    autonomousMultiStep: ready && verified
  };

  if (verified) {
    limitations.push("Tool calls use Nexus' portable nexus-tool JSON protocol (verified by live probe; native provider function-calling APIs are not used).");
  }
  if (declared.includes("vision")) {
    limitations.push("Image understanding comes from model metadata; the capability probe sends text only.");
  }
  if (ready) {
    limitations.push("Administrator operations still trigger a Windows UAC prompt; destructive actions still need user approval in Nexus.");
  }
  for (const extra of input.extraLimitations ?? []) {
    if (extra && !limitations.includes(extra)) limitations.push(extra);
  }

  return {
    modelId: input.modelId,
    status,
    label: statusLabel(status),
    color: statusColor(status),
    flags,
    providerSupport: input.available,
    toolProtocolVerified: verified,
    desktopVerified: Boolean(ready),
    desktopDetail: input.desktop?.detail,
    lastTestedAt: input.lastTestedAt ?? null,
    limitations,
    configHash: input.configHash,
    testDetail
  };
}

/** A cache-less report for models that have never been probed. */
export function untestedReport(input: {
  modelId: string;
  available: boolean;
  declared: string[];
  configHash: string;
  extraLimitations?: string[];
}): CapabilityReport {
  const base = buildCapabilityReport({
    modelId: input.modelId,
    available: input.available,
    declared: input.declared,
    configHash: input.configHash,
    gotText: false,
    toolProtocolVerified: false,
    probeError: input.available ? null : "Provider or access method is not configured on this server.",
    probeDetail: input.available ? "Not verified yet — run the capability test." : undefined,
    desktop: null,
    lastTestedAt: null,
    extraLimitations: input.extraLimitations
  });
  if (!input.available) return base;
  return {
    ...base,
    status: "untested",
    label: statusLabel("untested"),
    color: "gray",
    flags: {
      ...emptyFlags(),
      text: true,
      vision: input.declared.includes("vision")
    },
    testDetail: "Not verified yet — run the capability test.",
    limitations: [
      "Not verified yet. Nexus will not claim computer control until a live tool-use probe and a desktop execution test both pass.",
      ...(input.extraLimitations ?? [])
    ]
  };
}
