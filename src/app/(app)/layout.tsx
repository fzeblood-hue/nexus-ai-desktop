import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppShell } from "@/components/app/app-shell";

// The app layout reads the session cookie on every request. Without this Next
// prerenders /chat, /models, /projects and /settings at build time (no cookie →
// redirect to /login baked into the static HTML), so after signing in every
// click bounced back to the login page.
export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user) redirect("/login");

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, avatar_url")
    .eq("id", user.id)
    .maybeSingle();

  const metaName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    "";

  return (
    <AppShell
      user={{
        email: user.email ?? "",
        name: profile?.full_name || metaName,
        avatarUrl: (profile?.avatar_url as string | null | undefined) ?? null
      }}
    >
      {children}
    </AppShell>
  );
}
