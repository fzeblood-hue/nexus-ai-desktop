/**
 * Repetition + conversation-intent helpers (pure, shared by server and client).
 *
 * The free Nemotron relay sometimes re-emits the previous answer nearly
 * verbatim, and the agent used to treat "verify it" / "continue" as brand-new
 * requests. These helpers make those cases detectable without another model.
 */

export function normalizeForCompare(raw: string): string {
  return String(raw ?? "")
    .toLowerCase()
    .replace(/```[\s\S]*?```/g, " ") // code blocks: compare shape, not exact whitespace
    .replace(/https?:\/\/\S+/g, " url ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenize(text: string): string[] {
  return normalizeForCompare(text).split(" ").filter((w) => w.length > 0);
}

function shingles(tokens: string[], size = 2): Set<string> {
  const out = new Set<string>();
  if (tokens.length === 0) return out;
  if (tokens.length < size) {
    out.add(tokens.join(" "));
    return out;
  }
  for (let i = 0; i <= tokens.length - size; i++) out.add(tokens.slice(i, i + size).join(" "));
  return out;
}

/** 0..1 similarity — bigram Jaccard blended with word overlap. */
export function textSimilarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (ta.length === 0 || tb.length === 0) return 0;
  if (normalizeForCompare(a) === normalizeForCompare(b)) return 1;
  const sa = shingles(ta);
  const sb = shingles(tb);
  let inter = 0;
  for (const s of sa) if (sb.has(s)) inter++;
  const uni = sa.size + sb.size - inter;
  const jaccard = uni > 0 ? inter / uni : 0;
  const setA = new Set(ta);
  const setB = new Set(tb);
  let wordInter = 0;
  for (const w of setA) if (setB.has(w)) wordInter++;
  const wordUnion = setA.size + setB.size - wordInter;
  const words = wordUnion > 0 ? wordInter / wordUnion : 0;
  return Math.max(jaccard, words * 0.95);
}

/** True when `candidate` is a near-repeat of a previous assistant reply. */
export function isSubstantiallySimilar(candidate: string, previous: string, threshold = 0.84): boolean {
  const a = normalizeForCompare(candidate);
  const b = normalizeForCompare(previous);
  if (a.length < 60 || b.length < 60) return false;
  if (Math.abs(a.length - b.length) < 40 && a === b) return true;
  return textSimilarity(candidate, previous) >= threshold;
}

export type ConversationIntent = "greeting" | "verify" | "continue" | "cancel" | "other";

const GREETING_RE =
  /^(?:yo+|hey+|hi+|hello+|sup|wass?up|wsp|what'?s\s+up|morning|good\s+(?:morning|evening|afternoon)|how'?s\s+it\s+going|how\s+are\s+you)[\s!.,?]*$/i;

const VERIFY_RE =
  /^(?:please\s+)?(?:verify|check|confirm|validate)(?:\s+(?:it|that|this|the\s+(?:task|result|app|build)))?[\s.!?]*$|^(?:did\s+(?:it|that)\s+work|is\s+it\s+(?:working|running|open)\??)[\s.!?]*$/i;

const CONTINUE_RE =
  /^(?:please\s+)?(?:continue|resume|keep\s+going|carry\s+on|finish\s+it|go\s+on|continue\s+the\s+task)[\s.!?]*$/i;

const CANCEL_RE = /^(?:cancel|stop|abort|never\s*mind|forget\s+it)[\s.!?]*$/i;

export function detectConversationIntent(raw: string): ConversationIntent {
  const t = String(raw ?? "").trim();
  if (!t) return "other";
  if (GREETING_RE.test(t)) return "greeting";
  if (VERIFY_RE.test(t)) return "verify";
  if (CONTINUE_RE.test(t)) return "continue";
  if (CANCEL_RE.test(t)) return "cancel";
  return "other";
}
