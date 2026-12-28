import Link from "next/link";
import { ArrowLeft, FileText } from "lucide-react";
import { Aurora } from "@/components/ui/aurora";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata = {
  title: "Terms of Service",
  description: `Terms of Service for ${SITE_NAME} and the Nexus AI Discord bot.`
};

export default function TermsPage() {
  return (
    <div className="relative min-h-screen bg-ink-950">
      <Aurora />
      <div className="relative mx-auto max-w-3xl px-6 py-10 sm:py-16">
        <Link href="/" className="mb-10 inline-flex items-center gap-2 text-sm text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <h1 className="font-display text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">
          Terms of Service
        </h1>
        <p className="mt-3 text-sm text-muted">
          Effective {new Date().getFullYear()} · {SITE_URL.replace(/^https?:\/\//, "")}
        </p>

        <section className="panel mt-8 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <FileText className="h-5 w-5 text-violet-400" /> Using Nexus AI
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              These terms cover the {SITE_NAME} website, desktop app, and the Nexus AI Discord bot
              (&quot;the Service&quot;). By using the Service you agree to use it lawfully and in
              line with Discord&apos;s Terms of Service and Community Guidelines.
            </p>
            <p>
              The Discord bot provides support-ticket automation, FAQ answers, moderation filters,
              and server announcements on behalf of server owners and staff. Server owners are
              responsible for how the bot is configured and used in their server.
            </p>
            <p>
              Do not abuse the Service: no spam, harassment, attempts to bypass rate limits, or
              use of the bot to break Discord&apos;s rules or applicable law. We may suspend or
              remove access for abuse.
            </p>
            <p>
              You must be at least 13 years old (16 in the EEA/UK) to use the Service. The Service
              is provided &quot;as is&quot; without warranties, and we may update these terms; material
              changes will be announced in the app or server.
            </p>
            <p>
              Questions about these terms can be sent to the server owner or support contact listed
              in the Discord server where the bot is installed.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
