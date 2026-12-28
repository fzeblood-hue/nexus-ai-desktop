import Link from "next/link";
import { ArrowLeft, FileText, ShieldCheck, Scale, Accessibility } from "lucide-react";
import { NexusLogo } from "@/components/ui/logo";
import { Aurora } from "@/components/ui/aurora";
import { SITE_URL, SITE_NAME } from "@/lib/site";

export const metadata = {
  title: "Legal",
  description: "Nexus AI terms of service, privacy policy, DMCA designated agent and accessibility statement."
};

const DMCA_AGENT =
  process.env.DMCA_AGENT_NAME?.trim() || "Nexus AI Designated Agent";
const DMCA_EMAIL = process.env.DMCA_AGENT_EMAIL?.trim() || "dmca@nexus-ai.local";
const MAIL_ADDRESS =
  process.env.MAIL_ADDRESS?.trim() || "Nexus AI · Legal Department · [add your registered mailing address in MAIL_ADDRESS]";

export default function LegalPage() {
  return (
    <div className="relative min-h-screen bg-ink-950">
      <Aurora />
      <div className="relative mx-auto max-w-3xl px-6 py-10 sm:py-16">
        <Link href="/" className="mb-10 inline-flex items-center gap-2 text-sm text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <h1 className="font-display text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">
          Legal &amp; policies
        </h1>
        <p className="mt-3 text-sm text-muted">
          Effective {new Date().getFullYear()} · {SITE_URL.replace(/^https?:\/\//, "")}
        </p>

        <nav className="mt-8 flex flex-wrap gap-2 text-xs">
          {[
            ["#terms", "Terms of Service"],
            ["#privacy", "Privacy Policy"],
            ["#dmca", "DMCA"],
            ["#accessibility", "Accessibility"],
            ["#billing", "Renewals & cancellation"]
          ].map(([href, label]) => (
            <a key={href} href={href} className="rounded-xl border border-ink-700 bg-ink-850 px-3.5 py-2 font-medium text-muted hover:text-fg">
              {label}
            </a>
          ))}
        </nav>

        <section id="terms" className="panel mt-8 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <FileText className="h-5 w-5 text-violet-400" /> Terms of Service
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              By creating an account you agree to use {SITE_NAME} lawfully and to keep your credentials
              secure. You must be at least 13 years old (16 in the EEA/UK) to use the service; accounts
              that misrepresent age are removed.
            </p>
            <p>
              You are responsible for content you submit and for the code you generate and deploy. The
              service is provided &quot;as is&quot; without warranties; we may suspend accounts that abuse
              the platform, attempt to bypass rate limits, or violate applicable law.
            </p>
            <p>
              We may update these terms. Material changes will be announced in the app or by email.
            </p>
          </div>
        </section>

        <section id="privacy" className="panel mt-5 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <ShieldCheck className="h-5 w-5 text-violet-400" /> Privacy Policy
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              We store the account details you provide (name, email, password hash), your preferences,
              conversation history and uploaded files, solely to operate the service. Data is isolated
              per-user with row-level security. We do not sell personal data.
            </p>
            <p>
              Fonts are self-hosted at build time; we do not load Google Fonts at runtime. We do not run
              session replay or third-party tracking scripts by default. You can export or permanently
              delete your data from Settings → Data &amp; privacy.
            </p>
            <p>
              Transactional emails (e.g. account-deletion confirmation) are sent only when you trigger
              them. Marketing emails include an unsubscribe link and our postal address:
              <span className="block pt-1 text-fg">{MAIL_ADDRESS}</span>
            </p>
          </div>
        </section>

        <section id="dmca" className="panel mt-5 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <Scale className="h-5 w-5 text-violet-400" /> DMCA designated agent
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              Copyright complaints for user-generated content should be directed to our designated agent
              registered with the U.S. Copyright Office:
            </p>
            <p className="rounded-xl border border-ink-700 bg-ink-900/60 p-4 text-fg">
              <span className="block font-medium">{DMCA_AGENT}</span>
              <span className="block">Email: {DMCA_EMAIL}</span>
              <span className="block">{MAIL_ADDRESS}</span>
            </p>
            <p>
              Include the URL of the material, a description of the copyrighted work, your contact
              information, and a good-faith statement as required by 17 U.S.C. § 512(c)(3).
            </p>
          </div>
        </section>

        <section id="accessibility" className="panel mt-5 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <Accessibility className="h-5 w-5 text-violet-400" /> Accessibility statement
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              We aim to meet WCAG 2.1 AA: semantic landmarks, keyboard-navigable controls, visible focus
              outlines, a skip-to-content link, and respect for reduced-motion preferences. If you
              encounter a barrier, contact us and we will address it.
            </p>
          </div>
        </section>

        <section id="billing" className="panel mt-5 p-6 sm:p-8">
          <h2 className="text-xl font-semibold">Renewals &amp; cancellation</h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              Where a paid subscription is offered, the renewal date, price and billing interval are shown
              next to the subscribe button before you confirm. You can cancel any time from Settings →
              Data &amp; privacy; cancellation stops the next renewal and instructions are shown at the
              point of purchase.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
