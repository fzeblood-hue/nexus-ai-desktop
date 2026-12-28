"use client";

/**
 * Computer-control + tool approval settings.
 * - Control mode defaults ON in the desktop app ("always toggle on when downloaded").
 * - Tool approvals remembered once the user picks "Always allow".
 * - Settings live in one place; the chat view and Settings page stay in sync
 *   through a custom window event.
 */

export const CONTROL_KEY = "nexus-desktop-control";
export const ALLOW_ALL_KEY = "nexus-tool-allow-all";
export const CONTROL_EVENT = "nexus:control-changed";

export function isDesktopApp(): boolean {
  return typeof window !== "undefined" && Boolean(window.nexusDesktop?.isDesktop);
}

export function getControlEnabled(): boolean {
  try {
    const v = localStorage.getItem(CONTROL_KEY);
    if (v === "0") return false;
    if (v === "1") return true;
  } catch {
    // storage unavailable
  }
  return true; // default ON
}

export function setControlEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(CONTROL_KEY, enabled ? "1" : "0");
  } catch {
    // storage unavailable
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CONTROL_EVENT, { detail: { control: enabled } }));
  }
}

export function isAutoApproveEnabled(): boolean {
  try {
    return localStorage.getItem(ALLOW_ALL_KEY) === "1";
  } catch {
    return false;
  }
}

export function setAutoApproveEnabled(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(ALLOW_ALL_KEY, "1");
    else localStorage.removeItem(ALLOW_ALL_KEY);
  } catch {
    // storage unavailable
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(CONTROL_EVENT, { detail: { control: getControlEnabled() } }));
  }
}

export function resetToolApprovals(): void {
  setAutoApproveEnabled(false);
}
