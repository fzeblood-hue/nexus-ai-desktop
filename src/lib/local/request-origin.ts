/**
 * Public origin of an incoming request.
 *
 * Next.js builds `request.nextUrl` from its own bind address and the forwarded
 * protocol, so behind a TLS-terminating proxy (Render, nginx, a tunnel) it can
 * read `https://localhost:10000` instead of the public host. OAuth redirect
 * URIs and emailed links must use the host the browser actually visited.
 */

function firstHeaderValue(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(",")[0]?.trim();
  return first || null;
}

function parseHost(raw: string | null): { host: string; hostname: string } | null {
  if (!raw) return null;
  if (/[\s/\\@?#]/.test(raw)) return null;
  try {
    const url = new URL(`http://${raw}`);
    if (!url.hostname) return null;
    return { host: url.host, hostname: url.hostname.toLowerCase() };
  } catch {
    return null;
  }
}

function isLoopbackHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname === "[::1]" ||
    hostname === "0.0.0.0"
  );
}

function configuredSiteOrigin(): string | null {
  const raw = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function publicOrigin(request: Request): string {
  const headers = request.headers;
  const host =
    parseHost(firstHeaderValue(headers.get("x-forwarded-host"))) ??
    parseHost(firstHeaderValue(headers.get("host")));

  const forwardedProto = firstHeaderValue(headers.get("x-forwarded-proto"))?.toLowerCase();
  const requestProto = (() => {
    try {
      return new URL(request.url).protocol.replace(":", "");
    } catch {
      return "http";
    }
  })();
  const proto = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto : requestProto;

  // A real public Host header (custom domain, tunnel, direct proxy pass-through).
  if (host && !isLoopbackHostname(host.hostname)) {
    return `${proto}://${host.host}`;
  }

  // Loopback host + HTTPS means TLS was terminated by an upstream proxy that
  // rewrote Host to the app's local bind address. Use the configured public URL.
  if (proto === "https") {
    const configured = configuredSiteOrigin();
    if (configured) return configured;
  }

  // Genuine local development: NEXT_PUBLIC_SITE_URL may point at production,
  // but the OAuth state cookie lives on localhost, so the local origin wins.
  if (host) return `${proto}://${host.host}`;

  return configuredSiteOrigin() ?? new URL(request.url).origin;
}
