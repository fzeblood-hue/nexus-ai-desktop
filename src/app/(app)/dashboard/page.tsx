import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { publicModelList } from "@/lib/providers/registry";
import { HomeComposer } from "@/components/dashboard/home-composer";
import TextReveal3D from "@/components/ui/text-reveal-3d";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const supabase = await createClient();
  const {
    data: { user }
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [profileRes, prefsRes] = await Promise.all([
    supabase.from("profiles").select("full_name, avatar_url, created_at").eq("id", user.id).maybeSingle(),
    supabase.from("user_preferences").select("*").eq("user_id", user.id).maybeSingle()
  ]);

  const models = publicModelList();
  const profile = profileRes.data;
  const prefs = prefsRes.data;

  const metaName =
    (user.user_metadata?.full_name as string | undefined) ??
    (user.user_metadata?.name as string | undefined) ??
    "";
  const name = (profile?.full_name || metaName || user.email || "").split("@")[0];

  return (
    <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8">
      <div className="animate-fade-up">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Welcome back{name ? `, ${name}` : ""}
        </h1>
        <p className="mt-1.5 text-sm text-muted">
          Ask anything, attach a file, or start talking.
        </p>
      </div>

      {/* 3D text reveal — scroll-driven drum on top */}
      <div className="-mx-5 sm:-mx-8">
        <TextReveal3D
          items={["Chat.", "Compare.", "Generate.", "Build.", "Nexus AI."]}
          as="h2"
          height="40vh"
          scrollDistance="62vh"
          fontSize="clamp(2rem, 5vw, 3.5rem)"
          startRotation={0}
          textClassName="font-display text-fg"
          className="select-none"
        />
      </div>

      {/* ChatGPT-style composer — sits below the text */}
      <div className="mt-2">
        <HomeComposer models={models} initialModel={prefs?.default_model_id ?? null} />
      </div>

      {/* Scroll runway so the drum can turn all the way to "Nexus AI." */}
      <div aria-hidden="true" className="h-[48vh]" />
    </div>
  );
}
