/**
 * Pure helpers for honest model selection and request-intent detection.
 * Shared by the chat UI, the chat route and the tests under `tests/`.
 */

import type { FreeBadge } from "./providers/registry";

export interface SelectableModel {
  id: string;
  provider: string;
  name?: string;
  capabilities: string[];
  available: boolean;
  free?: { badge: FreeBadge | string; blockedInFreeMode?: boolean; local?: boolean };
  local?: boolean;
}

/** Badges that mean the currently configured access method costs no money. */
export const FREE_BADGES: ReadonlyArray<string> = ["free", "free-local", "free-limited"];

export function isFreeBadge(badge: string | undefined | null): boolean {
  return Boolean(badge && FREE_BADGES.includes(badge));
}

export function modelIsFree(m: Pick<SelectableModel, "free">): boolean {
  return isFreeBadge(m.free?.badge);
}

/** FREE MODE blocks paid keys and promotional trial credits; never local/free/limited-free. */
export function modelBlockedInFreeMode(m: Pick<SelectableModel, "free">): boolean {
  if (!m.free) return true;
  if (typeof m.free.blockedInFreeMode === "boolean") return m.free.blockedInFreeMode;
  return !isFreeBadge(m.free.badge);
}

export interface FreePickOptions {
  /** The request needs tool calling (computer control, files, projects). */
  requiresTools?: boolean;
  /** User's preferred free model id. */
  preferredFree?: string | null;
  /** User prefers a local model when one is available. */
  preferLocal?: boolean;
  /** Explicit override chosen by the user (still must be free + eligible). */
  override?: string | null;
}

export interface ScoredModel {
  model: SelectableModel;
  score: number;
  reasons: string[];
}

/**
 * Rank genuinely free models for automatic selection. Capability beats speed:
 * a tool-capable free model outranks a faster model that cannot call tools.
 */
export function rankFreeModels(list: SelectableModel[], opts: FreePickOptions = {}): ScoredModel[] {
  const preferred = (opts.preferredFree || "").trim().toLowerCase();
  const out: ScoredModel[] = [];
  for (const m of list) {
    if (!m.available) continue;
    if (!modelIsFree(m) || modelBlockedInFreeMode(m)) continue;
    const caps = m.capabilities ?? [];
    if (opts.requiresTools && !caps.includes("tools")) continue;
    const reasons: string[] = [];
    let score = 0;
    if (opts.override && m.id === opts.override) {
      score += 500;
      reasons.push("user override");
    }
    if (preferred && (m.id.toLowerCase() === preferred || (m.name || "").toLowerCase().includes(preferred))) {
      score += 200;
      reasons.push("preferred free model");
    }
    const local = Boolean(m.local || m.free?.local);
    if (opts.preferLocal && local) {
      score += 80;
      reasons.push("local preference");
    }
    const badge = m.free?.badge;
    if (badge === "free") score += 40;
    else if (badge === "free-local") score += 35;
    else if (badge === "free-limited") score += 20;
    if (caps.includes("tools")) {
      score += 25;
      reasons.push("tool calling");
    }
    if (caps.includes("vision")) score += 5;
    if (caps.includes("long-context")) score += 5;
    // Small tie-breaker that keeps registry order meaningful.
    score -= out.length * 0.01;
    out.push({ model: m, score, reasons });
  }
  return out.sort((a, b) => b.score - a.score);
}

export function pickBestFreeModel(list: SelectableModel[], opts: FreePickOptions = {}): SelectableModel | null {
  return rankFreeModels(list, opts)[0]?.model ?? null;
}

const COMPUTER_CONTROL_PATTERNS: RegExp[] = [
  /\b(open|launch|start|close|kill|focus|restart)\s+(the\s+)?(app|application|program|exe|window|process)\b/i,
  /\b(open|launch|start|close|kill|focus|restart)\s+(notepad|calculator|calc|explorer|file explorer|cmd|command prompt|powershell|terminal|task manager|control panel|registry editor|regedit|settings|paint|chrome|edge|firefox|brave|spotify|steam|discord|vscode|visual studio code|word|excel|outlook)\b/i,
  /\b(my|the)\s+(computer|pc|desktop|laptop|machine|windows)\b/i,
  /\b(on|from)\s+(this|my)\s+(computer|pc|desktop|laptop)\b/i,
  /\b(run|execute)\s+(a\s+|this\s+|the\s+)?(command|powershell|shell|cmd|script|terminal)\b/i,
  /\b(powershell|cmd\.exe|command prompt|shell command)\b/i,
  /\b(take|capture)\s+(a\s+)?screenshot\b/i,
  /\b(system info|system information|running processes|list processes|list windows|task list)\b/i,
  /\b(install|uninstall)\s+(the\s+)?(app|application|program|software|package)\b/i,
  /\b(administrator|admin rights|admin privileges|elevate|elevation|uac|run as admin)\b/i,
  /\b(windows\s+(services?|registry|update|settings|drivers?|firewall|defender))\b/i,
  /\b(change|modify|edit)\s+(the\s+)?(system\s+)?(registry|services?|hosts file|environment variables?|power settings?)\b/i,
  /\bclipboard\b/i,
  /\b(list|browse|read|write|delete|create|search)\s+(files?|folders?|directories)\s+(on|in)\s+(my|this)\s+(computer|pc|desktop)\b/i
];

/** Heuristic: does this user request ask Nexus to operate the local Windows machine? */
export function looksLikeComputerControlRequest(text: string): boolean {
  const t = (text || "").trim();
  if (!t || t.length > 8000) return false;
  // "open the app I built" inside a coding context is usually project work, not
  // desktop takeover — still allow it when it explicitly names the computer/PC.
  return COMPUTER_CONTROL_PATTERNS.some((re) => re.test(t));
}

/**
 * Heuristic mirrored from the Electron privilege analyzer so the approval card
 * can tell the user a UAC prompt is likely. The authoritative decision is made
 * by the desktop process at execution time.
 */
const ADMIN_COMMAND_PATTERNS: RegExp[] = [
  /\b(sc|sc\.exe)\s+(create|delete|config|start|stop|pause|failure|sdset)\b/i,
  /\b(Set-Service|New-Service|Remove-Service|Stop-Service|Start-Service|Restart-Service|Suspend-Service|Resume-Service)\b/i,
  /\b(service|services\.msc)\b/i,
  /\breg(\.exe)?\s+(add|delete|import|restore|load|unload)\b/i,
  /\b(regedit|registry)\b/i,
  /\b(New-ItemProperty|Set-ItemProperty|Remove-ItemProperty|New-Item|Remove-Item)\b[^\n]*(HKLM|HKEY_LOCAL_MACHINE|HKCR|HKEY_CLASSES_ROOT)/i,
  /\b(powercfg|bcdedit|diskpart|format|chkdsk|sfc|dism|pnputil|netsh\s+(advfirewall|interface|wlan|winsock)|takeown|icacls|cipher|vssadmin|wbadmin|schtasks|wevtutil|wmic)\b/i,
  /\bwinget\s+(install|upgrade|uninstall)\b[^\n]*(--scope\s+machine|--machine|-m\b)/i,
  /\bmsiexec\b/i,
  /\b(Set-ExecutionPolicy|Set-MpPreference|Add-MpPreference|Set-NetFirewallProfile|New-NetFirewallRule|Disable-NetFirewallRule|Enable-PSRemoting|Set-ItemProperty.*HKLM)\b/i,
  /\b(iwr|irm|Invoke-WebRequest|Invoke-RestMethod|curl|wget)\b[^\n]*\|\s*(iex|Invoke-Expression)\b/i,
  /\b(wsl\s+--install|Enable-WindowsOptionalFeature|Disable-WindowsOptionalFeature|dism\b)/i,
  /(^|[\s"'])([a-zA-Z]:\\(Windows|Program Files|Program Files \(x86\)|ProgramData)\b)/i,
  /\b(shutdown|restart-computer|stop-computer)\b/i
];

export function likelyNeedsElevationCommand(text: string): boolean {
  const s = String(text ?? "");
  if (!s.trim()) return false;
  return ADMIN_COMMAND_PATTERNS.some((re) => re.test(s));
}

export function likelyNeedsElevationApp(appName: string): boolean {
  const s = String(appName ?? "").toLowerCase();
  return /\b(regedit|registry editor|services\.msc|services|computer management|disk management|diskpart|gpedit|secpol|eventvwr|event viewer|task scheduler|taskschd|mmc|windows update|windows defender|firewall|powershell ise|cmd \(admin\)|command prompt \(admin\))\b/.test(s);
}
