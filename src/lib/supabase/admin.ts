import { createClient } from "@supabase/supabase-js";
import { createLocalServerClient } from "@/lib/local/server-client";
import { isSupabaseConfigured } from "@/lib/supabase/server";

/**
 * Service-role client. Server-only. Never import from a client component.
 * Used only for admin-level operations (e.g. deleting storage objects).
 */
export function createAdminClient() {
  if (!isSupabaseConfigured()) {
    return createLocalServerClient() as unknown as ReturnType<typeof createClient>;
  }
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } }
  );
}
