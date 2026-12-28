/**
 * Direct Google OAuth 2.0 (authorization code flow) for the local backend.
 * Works without Supabase — only needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET.
 */

export const GOOGLE_STATE_COOKIE = "nexus_oauth_state";
export const GOOGLE_STATE_TTL_SECONDS = 600;
/** Short-lived profile handoff when Google is used only to prefill the sign-up form. */
export const GOOGLE_PREFILL_COOKIE = "nexus_oauth_prefill";
export const GOOGLE_PREFILL_TTL_SECONDS = 600;

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
}

export function getGoogleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  if (clientId.includes("your-") || clientSecret.includes("your-")) return null;
  return { clientId, clientSecret };
}

export function isGoogleOAuthConfigured(): boolean {
  return getGoogleConfig() !== null;
}

export function googleRedirectUri(origin: string): string {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const base = site && /^https?:\/\//.test(site) ? site.replace(/\/+$/, "") : origin.replace(/\/+$/, "");
  return `${base}/api/local-auth/google/callback`;
}

export function googleAuthorizeUrl(cfg: GoogleConfig, redirectUri: string, state: string): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", cfg.clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", "openid email profile");
  url.searchParams.set("state", state);
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("access_type", "online");
  return url.toString();
}

export interface GoogleProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
}

export async function exchangeGoogleCode(
  cfg: GoogleConfig,
  code: string,
  redirectUri: string
): Promise<{ profile: GoogleProfile | null; error: string | null }> {
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code"
      })
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!tokenRes.ok || typeof tokenJson.access_token !== "string") {
      const desc = typeof tokenJson.error_description === "string" ? tokenJson.error_description : "Google token exchange failed";
      return { profile: null, error: desc };
    }

    const infoRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
      headers: { Authorization: `Bearer ${tokenJson.access_token}` }
    });
    const info = (await infoRes.json().catch(() => ({}))) as Record<string, unknown>;
    if (!infoRes.ok || typeof info.email !== "string" || typeof info.sub !== "string") {
      return { profile: null, error: "Could not read your Google profile" };
    }

    return {
      profile: {
        sub: info.sub,
        email: info.email.trim().toLowerCase(),
        email_verified: info.email_verified === true || info.email_verified === "true",
        name: typeof info.name === "string" ? info.name : undefined,
        picture: typeof info.picture === "string" ? info.picture : undefined
      },
      error: null
    };
  } catch (e) {
    return { profile: null, error: e instanceof Error ? e.message : "Google sign-in failed" };
  }
}
