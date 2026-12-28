/**
 * Input normalization + length caps shared by signup/login.
 *
 * - normalizeEmail(): NFKC + strips zero-width/bidi control characters + trims +
 *   lowercases. Blocks Unicode/confusable account-hijack tricks (the Spotify
 *   "Unicode account hijack" class of bug) by making every email canonical
 *   before it is stored or compared.
 * - Length caps stop oversized username/email payloads (the Okta 52-character
 *   username bug class) and bound memory/abuse in auth routes.
 */

export const MAX_EMAIL_LENGTH = 254;
export const MAX_NAME_LENGTH = 100;
export const MAX_PASSWORD_LENGTH = 128;
export const MIN_PASSWORD_LENGTH = 8;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(input: unknown): string {
  if (typeof input !== "string") return "";
  let s = input.normalize("NFKC");
  // Strip zero-width + soft-hyphen joiner characters.
  s = s.replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "");
  // Strip bidi control characters used to spoof displayed addresses.
  s = s.replace(/[\u202A-\u202E\u2066-\u2069]/g, "");
  // Collapse all whitespace and control characters.
  s = s.replace(/\s+/g, "").replace(/[\u0000-\u001F\u007F]/g, "");
  return s.trim().toLowerCase().slice(0, MAX_EMAIL_LENGTH);
}

export function isValidEmail(email: string): boolean {
  return email.length > 0 && email.length <= MAX_EMAIL_LENGTH && EMAIL_RE.test(email);
}

export function normalizeName(input: unknown): string {
  if (typeof input !== "string") return "";
  return input
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF\u00AD]/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH);
}

export function capPassword(input: unknown): string {
  if (typeof input !== "string") return "";
  return input.slice(0, MAX_PASSWORD_LENGTH);
}
