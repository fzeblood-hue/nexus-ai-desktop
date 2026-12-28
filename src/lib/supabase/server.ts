import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { createLocalServerClient } from "@/lib/local/server-client";

export function isSupabaseConfigured() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  return Boolean(url && key && !url.includes("your-project") && !key.includes("your-anon-key"));
}

/** True when running on the built-in local backend instead of Supabase. */
export function isLocalMode() {
  return !isSupabaseConfigured();
}

async function createRealClient() {
  const cookieStore = await cookies();

  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          } catch {
            // Called from a Server Component; middleware refreshes the session.
          }
        }
      }
    }
  );
}

export type ServerSupabaseClient = Awaited<ReturnType<typeof createRealClient>>;

export async function createClient(): Promise<ServerSupabaseClient> {
  if (!isSupabaseConfigured()) {
    return createLocalServerClient() as unknown as ServerSupabaseClient;
  }
  return createRealClient();
}

/** Returns the authenticated user (verified server-side) or null. */
export async function getSessionUser() {
  if (!isSupabaseConfigured()) {
    const local = createLocalServerClient();
    const { data } = await local.auth.getUser();
    return data.user;
  }
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) return null;
  return data.user;
}
