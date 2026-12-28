import Link from "next/link";
import { Sparkles, ShieldCheck, Layers, ArrowUpRight } from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { Aurora } from "@/components/ui/aurora";

const points = [
  { icon: Layers, title: "Every model, one workspace", text: "OpenAI, Gemini, Claude, Grok, DeepSeek, Mistral, Llama, Qwen and Cohere side by side." },
  { icon: Sparkles, title: "Yours, personalized", text: "Custom instructions and preferences follow you into every conversation." },
  { icon: ShieldCheck, title: "Private by design", text: "Your conversations live in your account, protected by row-level security." }
];

const providers = ["OpenAI", "Gemini", "Claude", "Grok", "DeepSeek", "Mistral", "Llama", "Qwen", "Cohere"];

export function AuthShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative min-h-screen overflow-hidden bg-ink-950">
      <Aurora variant="auth" />

      <div className="relative mx-auto grid min-h-screen max-w-6xl grid-cols-1 lg:grid-cols-[1.05fr_0.95fr]">
        {/* ---------- Left: story ---------- */}
        <div className="hidden flex-col justify-between py-12 pl-6 pr-10 lg:flex xl:pl-10">
          <div className="flex items-center gap-3">
            <Link href="/" className="w-fit transition-opacity hover:opacity-90">
              <NexusLogo size="lg" />
            </Link>
          </div>

          <div className="space-y-9">
            <div>
              <span className="mb-5 inline-flex items-center gap-2 rounded-full border border-violet-500/25 bg-violet-500/[0.08] px-3 py-1 text-[11px] font-medium uppercase tracking-[0.16em] text-violet-200/90 backdrop-blur-sm">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-violet-300" />
                </span>
                Multi-model AI workspace
              </span>
              <h1 className="font-display text-[50px] font-semibold leading-[1.02] tracking-[-0.035em] xl:text-[58px]">
                One workspace.
                <br />
                <span className="text-shimmer">Every model.</span>
              </h1>
              <p className="mt-5 max-w-md text-[15px] leading-relaxed text-muted">
                Nexus AI brings the best models from every provider into one clean, private chat
                workspace — with images, video and real code generation built in.
              </p>
            </div>

            <ul className="max-w-md space-y-2.5">
              {points.map((p) => (
                <li
                  key={p.title}
                  className="group flex gap-3.5 rounded-2xl border border-ink-700/50 bg-ink-900/35 p-3.5 backdrop-blur-sm transition-colors duration-300 hover:border-violet-500/30 hover:bg-ink-850/55"
                >
                  <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300 transition-transform duration-300 group-hover:scale-105">
                    <p.icon className="h-4 w-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium tracking-[-0.01em]">{p.title}</p>
                    <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{p.text}</p>
                  </div>
                </li>
              ))}
            </ul>

            <div className="flex max-w-md flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-muted/60">
              {providers.map((name) => (
                <span key={name} className="transition-colors hover:text-violet-200/80">
                  {name}
                </span>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 text-xs text-muted/70">
            <p>
              © {new Date().getFullYear()} Nexus AI ·{" "}
              <Link href="/legal" className="transition-colors hover:text-fg">Legal</Link> ·{" "}
              <Link href="/legal#privacy" className="transition-colors hover:text-fg">Privacy</Link>
            </p>
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-muted/70 transition-colors hover:text-fg"
            >
              Back to home <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
        </div>

        {/* ---------- Right: sign-in card ---------- */}
        <div className="relative flex items-center justify-center px-4 py-10 sm:px-8">
          <div className="w-full max-w-[430px]">
            <Link href="/" className="mb-8 flex justify-center lg:hidden">
              <NexusLogo size="lg" />
            </Link>
            <div className="auth-card animate-fade-up p-6 sm:p-8">{children}</div>
            <p className="mt-6 text-center text-[11px] text-muted/60 lg:hidden">
              © {new Date().getFullYear()} Nexus AI ·{" "}
              <Link href="/legal" className="hover:text-fg">Legal</Link> ·{" "}
              <Link href="/legal#privacy" className="hover:text-fg">Privacy</Link>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
