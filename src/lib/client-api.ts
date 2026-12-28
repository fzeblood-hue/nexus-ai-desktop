import { applyCustomThemeVars, getUiPrefs } from "./ui-prefs";

export async function apiFetch<T>(input: string, init?: RequestInit): Promise<T> {
  const res = await fetch(input, {
    ...init,
    headers: {
      ...(init?.body && !(init.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
      ...(init?.headers ?? {})
    }
  });
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // empty or non-JSON response
  }
  if (!res.ok) {
    const message =
      data && typeof data === "object" && "error" in data && typeof (data as { error: unknown }).error === "string"
        ? (data as { error: string }).error
        : `Request failed (${res.status})`;
    throw new Error(message);
  }
  return data as T;
}

export function notifyConversationsChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event("nexus:conversations"));
  }
}

/** Global "AI is working" state — shown in the app UI, the window title and the desktop taskbar. */
export interface AppActivity {
  working: boolean;
  label: string;
}

export const APP_ACTIVITY_EVENT = "nexus:activity";
const IDLE_ACTIVITY: AppActivity = { working: false, label: "" };
let currentActivity: AppActivity = IDLE_ACTIVITY;

export function getAppActivity(): AppActivity {
  return currentActivity;
}

export function setAppActivity(working: boolean, label?: string) {
  if (typeof window === "undefined") return;
  currentActivity = working
    ? { working: true, label: (label && label.trim()) || "Working…" }
    : IDLE_ACTIVITY;
  window.dispatchEvent(new CustomEvent<AppActivity>(APP_ACTIVITY_EVENT, { detail: currentActivity }));
  try {
    document.title = working ? `● ${currentActivity.label} — Nexus AI` : "Nexus AI";
  } catch {
    // title unavailable
  }
  try {
    window.nexusDesktop?.setActivity?.(working, currentActivity.label);
  } catch {
    // bridge unavailable
  }
}

export function themeTouchedThisSession(): boolean {
  try {
    return sessionStorage.getItem("nexus-theme-touched") === "1";
  } catch {
    return false;
  }
}

export function markThemeTouched(): void {
  try {
    sessionStorage.setItem("nexus-theme-touched", "1");
  } catch {
    // ignore
  }
}

export function applyTheme(theme: "dark" | "light" | "system") {
  try {
    localStorage.setItem("nexus-theme", theme);
    const resolved =
      theme === "system"
        ? window.matchMedia("(prefers-color-scheme: light)").matches
          ? "light"
          : "dark"
        : theme;
    document.documentElement.classList.toggle("light", resolved === "light");
    document.documentElement.dataset.theme = resolved;
    // Re-apply the custom palette for the newly resolved light/dark mode.
    applyCustomThemeVars(document.documentElement, getUiPrefs());
  } catch {
    // storage unavailable
  }
}
