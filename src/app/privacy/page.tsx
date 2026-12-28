import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Aurora } from "@/components/ui/aurora";
import { SITE_NAME, SITE_URL } from "@/lib/site";

export const metadata = {
  title: "Privacy Policy",
  description: `Privacy Policy for ${SITE_NAME} and the Nexus AI Discord bot.`
};

export default function PrivacyPage() {
  return (
    <div className="relative min-h-screen bg-ink-950">
      <Aurora />
      <div className="relative mx-auto max-w-3xl px-6 py-10 sm:py-16">
        <Link href="/" className="mb-10 inline-flex items-center gap-2 text-sm text-muted hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to home
        </Link>

        <h1 className="font-display text-4xl font-semibold tracking-[-0.03em] sm:text-5xl">
          Privacy Policy
        </h1>
        <p className="mt-3 text-sm text-muted">
          Effective {new Date().getFullYear()} · {SITE_URL.replace(/^https?:\/\//, "")}
        </p>

        <section className="panel mt-8 p-6 sm:p-8">
          <h2 className="flex items-center gap-2 text-xl font-semibold">
            <ShieldCheck className="h-5 w-5 text-violet-400" /> What we collect
          </h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted">
            <p>
              This policy covers the {SITE_NAME} website, desktop app, and the Nexus AI Discord bot.
              For the Discord bot we process message content that mentions the bot or is sent in
              support-ticket channels, Discord usernames/user IDs, server/channel IDs, ticket
              transcripts, and message attachments sent for support. This data is used solely to
              operate the bot: answering questions, managing tickets, moderation logs, and posting
              announcements requested by server staff.
            </p>
            <p>
              For the website and desktop app we store the account details you provide (name, email,
              password hash), preferences, conversation history and uploaded files to operate the
              Service. Data is isolated per user; we do not sell personal data.
            </p>
            <p>
              Bot data is stored on the server hosting the bot and is visible to the server&apos;s staff
              through Discord channels and logs. Ticket data is removed with ticket cleanup when
              tickets are closed and cleaned up. We do not share data with advertisers or third
              parties except as needed to run the Service or comply with law.
            </p>
            <p>
              You can request access to or deletion of your data, including bot ticket data, by
              contacting the server owner or support contact in the Discord server where the bot is
              installed. For the website app you can export or delete your data from Settings → Data
              &amp; privacy.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
