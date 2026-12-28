import Link from "next/link";
import {
  ArrowRight,
  Layers,
  ShieldCheck,
  Zap,
  Cpu,
  Scale,
  Image as ImageIcon,
  Film,
  Monitor,
  Download,
  FolderOpen,
  Terminal,
  Camera,
  Sparkles,
  CheckCircle2,
  ChevronDown,
  MessageSquare,
  Lock,
  History
} from "lucide-react";
import { Aurora } from "@/components/ui/aurora";
import { SiteNav } from "@/components/ui/site-nav";
import TextReveal3D from "@/components/ui/text-reveal-3d";
import { PROVIDERS, MODELS } from "@/lib/providers/registry";
import { SITE_URL, SITE_NAME, SITE_DESCRIPTION } from "@/lib/site";

const features = [
  {
    icon: Layers,
    title: "Every model, one workspace",
    text: "OpenAI, Google, Anthropic, xAI, DeepSeek, Mistral, Meta, Qwen and Cohere — switch models mid-conversation without losing context."
  },
  {
    icon: Zap,
    title: "Streaming chat that keeps up",
    text: "Token-by-token replies, markdown, syntax highlighting, stop and regenerate at any time, plus auto-continue for long answers."
  },
  {
    icon: Scale,
    title: "Compare models side by side",
    text: "Send one prompt to several models at once and read the answers in parallel — pick the best result in one click."
  },
  {
    icon: ImageIcon,
    title: "Images & motion clips",
    text: "Describe a picture or a scene and generate stills or cinematic animated clips right inside the chat."
  },
  {
    icon: Film,
    title: "Build anything, ship files",
    text: "Websites, apps, dashboards, scripts and games — complete runnable code saved straight into named project folders."
  },
  {
    icon: ShieldCheck,
    title: "Private by design",
    text: "Row-level security, server-side API keys, validated uploads, rate limiting and email-verified account deletion."
  }
];

const desktopFeatures = [
  { icon: FolderOpen, title: "Files", text: "Read, write, search and open files and folders on your machine." },
  { icon: Terminal, title: "Shell", text: "Run PowerShell or bash commands and get the real output back." },
  { icon: Camera, title: "Screen", text: "Capture your screen so Nexus can see and fix what you're working on." },
  { icon: Monitor, title: "System", text: "Inspect OS, CPU, memory, screen and processes — with approval on every step." }
];

const steps = [
  {
    icon: MessageSquare,
    title: "Ask in plain language",
    text: "Type a question, drop a screenshot or attach a project. Pick any model or let Nexus choose."
  },
  {
    icon: Sparkles,
    title: "Watch it build",
    text: "Streaming answers, live tool cards and files written into a real project folder as it works."
  },
  {
    icon: History,
    title: "Keep everything",
    text: "Chats are saved, pinned and searchable. Project folders stay on your computer, ready to open."
  }
];

const faqs = [
  {
    q: "What is Nexus AI?",
    a: "Nexus AI is a multi-model AI workspace for the web and Windows. It puts dozens of models from OpenAI, Google, Anthropic, xAI, DeepSeek, Mistral, Meta, Qwen, Cohere, Perplexity and Groq into one clean chat interface, with image and video generation, project files and an optional desktop app that can use your computer with your approval."
  },
  {
    q: "Is Nexus AI free to use?",
    a: "Yes. You can create an account and use the hosted free Nexus models at no cost. You can also add your own provider API keys, or run the whole app locally on your own computer with the desktop build."
  },
  {
    q: "Which AI models are supported?",
    a: `Nexus AI supports ${MODELS.length} models across ${PROVIDERS.length} providers, including GPT, Claude, Gemini, Grok, DeepSeek, Mistral, Llama, Qwen, Command, Sonar and Nexus Free models. Models are available according to the keys configured on your server.`
  },
  {
    q: "Can Nexus AI build websites, apps and scripts?",
    a: "Yes. Ask for a website, app, dashboard, game or Discord bot and Nexus writes complete runnable code. When a project is attached, generated files are saved into a folder named after the project, which you can open in Explorer or preview in your browser."
  },
  {
    q: "What can the desktop app do?",
    a: "The Nexus AI Desktop app adds local tools to chat: open and edit files, run shell commands, search folders, take screenshots, open apps and inspect system information. Every tool call is shown for approval before it runs."
  },
  {
    q: "How is my data protected?",
    a: "Conversations and project files belong to your account and are protected with row-level security. API keys stay on the server, uploads are validated, requests are rate limited and account deletion requires a one-time email confirmation link."
  }
];

export default function LandingPage() {
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": `${SITE_URL}/#organization`,
        name: SITE_NAME,
        url: SITE_URL,
        logo: `${SITE_URL}/icon.svg`,
        description: SITE_DESCRIPTION
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        name: SITE_NAME,
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        publisher: { "@id": `${SITE_URL}/#organization` }
      },
      {
        "@type": "SoftwareApplication",
        name: SITE_NAME,
        operatingSystem: "Web, Windows",
        applicationCategory: "ProductivityApplication",
        description: SITE_DESCRIPTION,
        url: SITE_URL,
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
        featureList: features.map((f) => f.title)
      },
      {
        "@type": "FAQPage",
        "@id": `${SITE_URL}/#faq`,
        mainEntity: faqs.map((f) => ({
          "@type": "Question",
          name: f.q,
          acceptedAnswer: { "@type": "Answer", text: f.a }
        }))
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE_URL },
          { "@type": "ListItem", position: 2, name: "Download", item: `${SITE_URL}/download` }
        ]
      }
    ]
  };

  const stats = [
    { value: `${MODELS.length}`, label: "AI models" },
    { value: `${PROVIDERS.length}`, label: "Providers" },
    { value: "0", label: "Keys on your device" },
    { value: "24/7", label: "Available" }
  ];

  return (
    <div className="relative min-h-screen overflow-x-clip bg-ink-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <Aurora />

      <div className="relative z-10">
        <SiteNav />

        <main id="main-content">
          {/* Hero */}
          <section className="relative mx-auto max-w-5xl px-6 pb-16 pt-10 text-center sm:pt-16">
            <p className="mx-auto mb-7 inline-flex items-center gap-2 rounded-full border border-ink-700/70 bg-ink-900/50 px-3.5 py-1.5 text-[12px] font-medium text-muted backdrop-blur">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-violet-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-violet-300" />
              </span>
              {MODELS.length} models · {PROVIDERS.length} providers · image &amp; video · desktop app
            </p>
            <h1 className="font-display text-[42px] font-medium leading-[1.02] tracking-[-0.04em] sm:text-[72px]">
              What&apos;s on your mind today?
              <br />
              <span className="bg-gradient-to-r from-violet-200 via-violet-300 to-fuchsia-300 bg-clip-text text-transparent">
                Every model can answer.
              </span>
            </h1>
            <p className="mx-auto mt-7 max-w-2xl text-[16px] leading-relaxed text-muted sm:text-[18px]">
              Chat with GPT, Gemini, Claude, Grok, DeepSeek, Mistral, Llama, Qwen and Cohere from one
              premium workspace. Compare answers, generate images and video, build real projects —
              and let the desktop app work on your computer.
            </p>
            <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
              <Link href="/register" className="btn-primary px-7 py-3.5 text-[15px] shadow-[0_0_60px_-16px_rgba(139,92,246,0.95)]">
                Create your free account
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/download" className="desktop-hidden btn-secondary px-7 py-3.5 text-[15px]">
                <Download className="h-4 w-4" /> Download for Windows
              </Link>
            </div>
            <p className="mt-4 flex flex-wrap items-center justify-center gap-4 text-[12px] text-muted/70">
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> No credit card</span>
              <span className="inline-flex items-center gap-1.5"><Lock className="h-3.5 w-3.5 text-violet-300" /> Private by design</span>
              <span className="inline-flex items-center gap-1.5"><Zap className="h-3.5 w-3.5 text-amber-300" /> Works in your browser</span>
            </p>

            <div className="mx-auto mt-12 grid max-w-3xl grid-cols-2 gap-3 sm:grid-cols-4">
              {stats.map((s) => (
                <div key={s.label} className="panel card-expand px-4 py-4 backdrop-blur">
                  <p className="font-display text-2xl font-semibold tracking-tight text-fg">{s.value}</p>
                  <p className="mt-0.5 text-[11px] uppercase tracking-wider text-muted/70">{s.label}</p>
                </div>
              ))}
            </div>
          </section>

          {/* 3D text reveal — pinned lines turning on a cylinder as you scroll */}
          <section aria-label="What Nexus AI does" className="relative">
            <TextReveal3D
              items={["Every model.", "One workspace.", "Images & motion.", "Build anything.", "Nexus AI."]}
              as="h2"
              height="80vh"
              scrollDistance="200vh"
              fontSize="clamp(2.8rem, 8vw, 6.2rem)"
              textClassName="font-display text-fg"
              className="select-none"
            />
          </section>

          {/* Features */}
          <section id="features" className="relative mx-auto max-w-6xl scroll-mt-24 px-6 pb-16">
            <div className="mb-7 flex flex-col items-center text-center">
              <span className="chip mb-3 border-violet-500/30 bg-violet-500/10 text-violet-200">
                <Cpu className="h-3 w-3" /> Everything in one place
              </span>
              <h2 className="font-display text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
                One workspace, every tool you need
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-muted">
                Built for people who use AI every day: chat, compare, generate, code and organize —
                without juggling ten tabs.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {features.map((f) => (
                <div
                  key={f.title}
                  className="card-expand group relative overflow-hidden rounded-2xl border border-ink-700/70 bg-ink-900/55 p-6 backdrop-blur"
                >
                  <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-violet-600/10 blur-2xl transition-all duration-500 group-hover:scale-125 group-hover:bg-violet-600/30" />
                  <span className="relative mb-4 flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300 transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-110">
                    <f.icon className="h-5 w-5" />
                  </span>
                  <h3 className="relative font-display text-[16px] font-semibold tracking-tight">{f.title}</h3>
                  <p className="relative mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
                  <span className="relative mt-4 inline-flex items-center gap-1 text-[12px] font-medium text-violet-300 opacity-0 transition-all duration-300 group-hover:translate-x-0.5 group-hover:opacity-100">
                    Explore it in chat <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              ))}
            </div>
          </section>

          {/* How it works */}
          <section className="relative mx-auto max-w-6xl px-6 pb-16">
            <div className="panel relative overflow-hidden p-6 sm:p-9">
              <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-500/50 to-transparent" />
              <div className="mb-7 text-center">
                <h2 className="font-display text-2xl font-medium tracking-[-0.02em] sm:text-3xl">Three steps, zero setup</h2>
                <p className="mt-2 text-sm text-muted">Sign up, pick a model, start building.</p>
              </div>
              <div className="grid gap-4 md:grid-cols-3">
                {steps.map((s, i) => (
                  <div key={s.title} className="relative rounded-2xl border border-ink-700/70 bg-ink-850/50 p-5">
                    <div className="mb-4 flex items-center justify-between">
                      <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
                        <s.icon className="h-4.5 w-4.5" />
                      </span>
                      <span className="font-mono text-[11px] text-muted/50">0{i + 1}</span>
                    </div>
                    <h3 className="font-display text-[16px] font-semibold tracking-tight">{s.title}</h3>
                    <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.text}</p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* Desktop app section */}
          <section className="relative mx-auto max-w-6xl px-6 pb-16">
            <div className="panel relative overflow-hidden p-6 sm:p-10">
              <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-violet-600/15 blur-3xl" />
              <div className="pointer-events-none absolute -bottom-24 -right-24 h-72 w-72 rounded-full bg-fuchsia-600/10 blur-3xl" />
              <div className="relative grid items-center gap-8 lg:grid-cols-[1.1fr_1fr]">
                <div>
                  <span className="chip mb-4 inline-flex items-center gap-1.5 border-violet-500/30 bg-violet-500/10 text-violet-200">
                    <Monitor className="h-3 w-3" /> Nexus AI Desktop
                  </span>
                  <h2 className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
                    Let Nexus actually <span className="text-violet-300">use your computer.</span>
                  </h2>
                  <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-muted">
                    The desktop app adds real local tools to chat: open and edit files, run commands,
                    search your folders, take screenshots and open apps. Flip on Control PC in the
                    composer and approve each tool call before it runs.
                  </p>
                  <div className="mt-7 flex flex-wrap gap-3">
                    <Link href="/download" className="desktop-hidden btn-primary px-6 py-3 text-[14px] shadow-[0_0_50px_-14px_rgba(139,92,246,0.9)]">
                      <Download className="h-4 w-4" /> Download for Windows
                    </Link>
                    <Link href="/download" className="desktop-hidden btn-secondary px-6 py-3 text-[14px]">
                      See everything it can do <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  {desktopFeatures.map((f) => (
                    <div key={f.title} className="card-expand rounded-2xl border border-ink-700/70 bg-ink-900/70 p-4 backdrop-blur">
                      <span className="mb-3 flex h-9 w-9 items-center justify-center rounded-xl border border-violet-500/25 bg-violet-500/10 text-violet-300">
                        <f.icon className="h-4.5 w-4.5" />
                      </span>
                      <h3 className="font-display text-[15px] font-semibold tracking-tight">{f.title}</h3>
                      <p className="mt-1 text-[13px] leading-relaxed text-muted">{f.text}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </section>

          {/* Providers */}
          <section className="relative mx-auto max-w-6xl px-6 pb-16">
            <div className="panel p-6 sm:p-8">
              <div className="mb-5 flex items-center gap-2 text-sm font-medium text-muted">
                <Cpu className="h-4 w-4 text-violet-400" /> Supported providers
              </div>
              <div className="flex flex-wrap gap-2">
                {PROVIDERS.map((p) => (
                  <span
                    key={p.id}
                    className="card-expand rounded-xl border border-ink-700 bg-ink-850/80 px-3.5 py-2 text-sm font-medium transition hover:border-violet-500/40 hover:text-violet-200"
                  >
                    {p.name}
                  </span>
                ))}
              </div>
            </div>
          </section>

          {/* FAQ */}
          <section id="faq" className="relative mx-auto max-w-3xl scroll-mt-24 px-6 pb-16">
            <div className="mb-6 text-center">
              <h2 className="font-display text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
                Questions, answered
              </h2>
              <p className="mt-2 text-sm text-muted">Everything you might want to know before signing up.</p>
            </div>
            <div className="space-y-2.5">
              {faqs.map((f) => (
                <details
                  key={f.q}
                  className="group rounded-2xl border border-ink-700/70 bg-ink-900/50 px-5 py-4 backdrop-blur transition hover:border-violet-500/30 open:border-violet-500/35 open:bg-ink-900/70"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 text-[15px] font-medium text-fg">
                    {f.q}
                    <ChevronDown className="h-4 w-4 shrink-0 text-muted transition-transform duration-300 group-open:rotate-180" />
                  </summary>
                  <p className="mt-3 text-sm leading-relaxed text-muted">{f.a}</p>
                </details>
              ))}
            </div>
          </section>

          {/* Final CTA */}
          <section className="relative mx-auto max-w-4xl px-6 pb-24 text-center">
            <div className="panel relative overflow-hidden px-6 py-10 sm:px-12">
              <div className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[520px] -translate-x-1/2 rounded-full bg-violet-600/20 blur-3xl" />
              <h2 className="relative font-display text-3xl font-medium tracking-[-0.03em] sm:text-4xl">
                Ready to try every model?
              </h2>
              <p className="relative mx-auto mt-3 max-w-md text-sm leading-relaxed text-muted">
                Create an account in seconds and start with the free Nexus models — no keys needed.
              </p>
              <div className="relative mt-7 flex flex-wrap items-center justify-center gap-3">
                <Link href="/register" className="btn-primary px-6 py-3 text-sm">
                  Get started free <ArrowRight className="h-4 w-4" />
                </Link>
                <Link href="/login" className="btn-secondary px-6 py-3 text-sm">
                  Sign in
                </Link>
              </div>
            </div>
          </section>
        </main>

        <footer className="relative border-t border-ink-700/60 py-9 text-center text-xs text-muted/70">
          <div className="mx-auto mb-3 flex max-w-6xl flex-wrap items-center justify-center gap-5 px-6 text-muted">
            <Link href="/" className="hover:text-fg">Home</Link>
            <Link href="/#features" className="hover:text-fg">Features</Link>
            <Link href="/#faq" className="hover:text-fg">FAQ</Link>
            <Link href="/download" className="desktop-hidden hover:text-fg">Download</Link>
            <Link href="/login" className="hover:text-fg">Sign in</Link>
            <Link href="/register" className="hover:text-fg">Get started</Link>
            <Link href="/legal" className="hover:text-fg">Legal</Link>
            <Link href="/legal#privacy" className="hover:text-fg">Privacy</Link>
            <Link href="/legal#dmca" className="hover:text-fg">DMCA</Link>
          </div>
          © {new Date().getFullYear()} Nexus AI · {SITE_URL.replace(/^https?:\/\//, "")}
          <p className="mx-auto mt-2 max-w-2xl px-6 text-[11px] text-muted/50">
            Nexus AI is a multi-model AI chat and desktop workspace supporting OpenAI, Google Gemini,
            Anthropic Claude, xAI Grok, DeepSeek, Mistral, Meta Llama, Qwen, Cohere, Perplexity and Groq.
          </p>
        </footer>
      </div>
    </div>
  );
}
