/**
 * Minimal transactional email sender.
 *
 * Configure ONE of:
 *   RESEND_API_KEY + MAIL_FROM        → sent through Resend (https://resend.com)
 *   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS + MAIL_FROM → sent through SMTP (nodemailer)
 *
 * If neither is configured, sendEmail() logs the message to the server console
 * and returns { delivered: false } so callers can surface a fallback link.
 */

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Set for marketing emails — adds CAN-SPAM unsubscribe/address footer + List-Unsubscribe header. */
  marketing?: boolean;
  unsubscribeUrl?: string;
}

export interface MailResult {
  delivered: boolean;
  via: "resend" | "smtp" | "console";
  error?: string;
}

function fromAddress(): string {
  return process.env.MAIL_FROM?.trim() || "Nexus AI <onboarding@resend.dev>";
}

/** Registered postal address required by CAN-SPAM in every marketing email. */
export function mailingAddress(): string {
  return (
    process.env.MAIL_ADDRESS?.trim() ||
    "Nexus AI · Legal Department · [set MAIL_ADDRESS in .env to your registered postal address]"
  );
}

/** Appends the CAN-SPAM footer (unsubscribe link + physical address) to marketing email bodies. */
function withMarketingFooter(msg: MailMessage): MailMessage {
  if (!msg.marketing) return msg;
  const unsub = msg.unsubscribeUrl?.trim() || "";
  const footerText = `\n\n---\nYou are receiving this because you opted in to Nexus AI updates.\n${unsub ? `Unsubscribe: ${unsub}\n` : "Unsubscribe: reply to this email with 'unsubscribe'.\n"}${mailingAddress()}`;
  const footerHtml = `<hr style="border:none;border-top:1px solid #2a2338;margin:24px 0"><p style="font-size:12px;color:#8b8aa0;line-height:1.6">You are receiving this because you opted in to Nexus AI updates.${
    unsub ? ` <a href="${unsub}" style="color:#a78bfa">Unsubscribe</a> or` : ""
  } reply to this email with “unsubscribe”.<br>${mailingAddress()}</p>`;
  return {
    ...msg,
    text: msg.text + footerText,
    html: msg.html ? msg.html + footerHtml : undefined
  };
}

export function mailConfigured(): boolean {
  const resend = Boolean(process.env.RESEND_API_KEY?.trim());
  const smtp = Boolean(
    process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()
  );
  return resend || smtp;
}

export async function sendEmail(raw: MailMessage): Promise<MailResult> {
  const from = fromAddress();
  const msg = withMarketingFooter(raw);
  const headers: Record<string, string> =
    msg.marketing && msg.unsubscribeUrl
      ? {
          "List-Unsubscribe": `<${msg.unsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click"
        }
      : {};

  // 1. Resend API (no dependency, plain fetch)
  if (process.env.RESEND_API_KEY?.trim()) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY.trim()}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from,
          to: [msg.to],
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
          ...(Object.keys(headers).length ? { headers } : {})
        })
      });
      if (res.ok) return { delivered: true, via: "resend" };
      const body = await res.text().catch(() => "");
      return {
        delivered: false,
        via: "resend",
        error: `Resend responded ${res.status}: ${body.slice(0, 200)}`
      };
    } catch (e) {
      return {
        delivered: false,
        via: "resend",
        error: e instanceof Error ? e.message : "Resend request failed"
      };
    }
  }

  // 2. SMTP via nodemailer
  if (process.env.SMTP_HOST?.trim() && process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim()) {
    try {
      // Imported lazily so environments without nodemailer still build.
      const nodemailer = await import("nodemailer");
      const port = Number(process.env.SMTP_PORT || 587);
      const transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST.trim(),
        port,
        secure: port === 465,
        auth: {
          user: process.env.SMTP_USER.trim(),
          pass: process.env.SMTP_PASS.trim()
        }
      });
      await transporter.sendMail({
        from,
        to: msg.to,
        subject: msg.subject,
        text: msg.text,
        html: msg.html,
        ...(Object.keys(headers).length ? { headers } : {})
      });
      return { delivered: true, via: "smtp" };
    } catch (e) {
      return {
        delivered: false,
        via: "smtp",
        error: e instanceof Error ? e.message : "SMTP send failed"
      };
    }
  }

  // 3. Not configured — log to the server console so the link is recoverable.
  console.log(`\n[mail] (not configured — printing instead)\nTo: ${msg.to}\nSubject: ${msg.subject}\n${msg.text}\n`);
  return { delivered: false, via: "console" };
}
