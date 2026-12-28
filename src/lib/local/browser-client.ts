/**
 * Browser-side drop-in for the Supabase auth client when Supabase env is absent.
 * Talks to /api/local-auth instead. Only auth methods are used from the browser.
 */

async function post(action: string, body: Record<string, unknown> = {}) {
  try {
    const res = await fetch(`/api/local-auth/${action}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok && !json.error) json.error = `Request failed (${res.status})`;
    return json;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Network error" };
  }
}

type AuthError = { message: string };

function errFrom(json: Record<string, unknown>): AuthError | null {
  return typeof json.error === "string" ? { message: json.error } : null;
}

export function createLocalBrowserClient() {
  return {
    auth: {
      async signInWithPassword({ email, password }: { email: string; password: string }) {
        const json = await post("login", { email, password });
        const error = errFrom(json);
        if (error) return { data: { user: null, session: null }, error };
        return {
          data: { user: json.user ?? null, session: { access_token: json.token ?? null } },
          error: null
        };
      },

      async signUp({
        email,
        password,
        options
      }: {
        email: string;
        password: string;
        options?: { data?: Record<string, unknown>; emailRedirectTo?: string };
      }) {
        const json = await post("register", {
          email,
          password,
          fullName: options?.data?.full_name ?? "",
          ageConfirmed: options?.data?.age_confirmed === true
        });
        const error = errFrom(json);
        if (error) return { data: { user: null, session: null }, error };
        return {
          data: {
            user: json.user ?? null,
            session: json.token ? { access_token: json.token as string } : null
          },
          error: null
        };
      },

      async signOut(opts?: { scope?: "global" | "local" | "others" }) {
        const json = await post("logout", { scope: opts?.scope ?? "local" });
        return { error: errFrom(json) };
      },

      async updateUser(attrs: { password?: string; data?: Record<string, unknown> }) {
        const json = await post("update", attrs as Record<string, unknown>);
        const error = errFrom(json);
        if (error) return { data: { user: null }, error };
        return { data: { user: json.user ?? null }, error: null };
      },

      async getUser() {
        try {
          const res = await fetch("/api/local-auth/user");
          if (!res.ok) return { data: { user: null }, error: { message: "Failed to load user" } };
          const json = (await res.json()) as { user?: unknown };
          return { data: { user: json.user ?? null }, error: null };
        } catch {
          return { data: { user: null }, error: { message: "Network error" } };
        }
      },

      async resetPasswordForEmail(_email: string, _opts?: { redirectTo?: string }) {
        return {
          data: null,
          error: {
            message:
              "Password reset emails need Supabase configured. Sign in and use Settings → Security to change your password."
          }
        };
      },

      async resend(_params: unknown) {
        return {
          data: null,
          error: { message: "Email verification needs Supabase configured." }
        };
      },

      async signInWithOAuth(params: { provider: string; options?: { redirectTo?: string } }) {
        if (params.provider !== "google") {
          return { data: null, error: { message: `Sign-in with ${params.provider} is not supported.` } };
        }
        let next = "/dashboard";
        let desktop = false;
        try {
          const target = params.options?.redirectTo;
          if (target) {
            const parsed = new URL(target, window.location.origin);
            const n = parsed.searchParams.get("next");
            if (n && n.startsWith("/") && !n.startsWith("//")) next = n;
          }
          desktop =
            new URLSearchParams(window.location.search).get("desktop") === "1" ||
            next.includes("desktop=1");
        } catch {
          // fall back to dashboard
        }
        const qs = new URLSearchParams({ next });
        if (desktop) qs.set("desktop", "1");
        window.location.href = `/api/local-auth/google?${qs.toString()}`;
        return { data: { provider: "google", url: `/api/local-auth/google` }, error: null };
      }
    }
  };
}

export type LocalBrowserClient = ReturnType<typeof createLocalBrowserClient>;
