/**
 * Client helper: hand the current browser session to the Nexus AI Desktop app.
 * Resolves with a one-time handoff code (or an error message to show the user).
 */
export async function handoffToDesktopApp(
  next = "/dashboard"
): Promise<{ code?: string; error?: string }> {
  try {
    const res = await fetch("/api/desktop-auth/code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ next })
    });
    const json = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
    if (!res.ok || !json.code) {
      return { error: json.error || "Could not hand off the sign-in to the desktop app." };
    }
    return { code: json.code };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Network error" };
  }
}

/** Navigate the browser to the handoff completion page, which fires nexus://auth. */
export function sendToAppComplete(code: string) {
  window.location.href = `/app-auth/complete?code=${encodeURIComponent(code)}`;
}
