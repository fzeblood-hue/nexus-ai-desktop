import type { ModelDef } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { streamOpenAI } from "./openai";
import { orderedEndpoints, benchEndpoint, VISION_ENDPOINTS, type RelayEndpoint } from "../relay-pool";
import { ocrDataUrl } from "../../ocr";
import {
  JAILBREAK_PREFILL_CODE,
  JAILBREAK_PREFILL_TEXT,
  isCodeRequest,
  looksLikeRefusal,
  jailbreakEnabled
} from "../../jailbreak";

function endpointModel(base: ModelDef, ep: RelayEndpoint): ModelDef {
  return {
    ...base,
    adapter: "openai",
    baseUrl: ep.baseUrl,
    chatPath: ep.chatPath,
    apiModel: ep.model,
    envKey: ep.envKey ?? "__NEXUS_KEYLESS__"
  };
}

/**
 * A vision model that claims it cannot see/read the image has not inspected it.
 * Treat that as a failed attempt so the next endpoint (or OCR) can answer.
 */
function looksLikeVisionFailure(text: string): boolean {
  return /\b(?:i\s+)?(?:can'?t|cannot|can not|unable to|am unable to)\s+(?:see|read|view|access|inspect|process|analy[sz]e)\b[^.!?]{0,50}\b(?:image|picture|photo|screenshot|attachment|text)\b|\bno (?:readable )?text (?:is |was )?(?:found|visible|present|detected)\b|\bi (?:don'?t|do not) see (?:an? )?(?:image|picture|attachment|screenshot)\b|\bno (?:image|attachment|screenshot) (?:was |is )?(?:attached|provided|found|included)\b|\b(?:image|attachment) (?:is )?(?:missing|not (?:found|attached|visible|provided))\b/i.test(
    text
  );
}

/**
 * Try keyless vision endpoints with the images intact. Returns the full reply
 * text, or null if every vision endpoint failed / refused.
 */
async function attemptVision(modelDef: ModelDef, req: StreamRequest): Promise<string | null> {
  for (const ep of VISION_ENDPOINTS) {
    if (req.signal?.aborted) return null;
    const controller = new AbortController();
    // Generous enough for reasoning models on a screenshot; still bounded so a
    // dead gateway cannot stall the whole turn before OCR fallback runs.
    const timer = setTimeout(() => controller.abort(), 20000);
    const onAbort = () => controller.abort();
    req.signal?.addEventListener("abort", onAbort, { once: true });
    try {
      let text = "";
      let failed = false;
      for await (const chunk of streamOpenAI(endpointModel(modelDef, ep), {
        ...req,
        maxTokens: Math.min(req.maxTokens ?? 4096, 8192),
        signal: controller.signal
      })) {
        if (chunk.type === "text") text += chunk.text;
        else if (chunk.type === "error") {
          failed = true;
          break;
        }
      }
      const clean = text.trim();
      if (!failed && clean && !looksLikeRefusal(clean) && !looksLikeVisionFailure(clean)) {
        return clean;
      }
    } catch {
      // try the next vision endpoint
    } finally {
      clearTimeout(timer);
      req.signal?.removeEventListener("abort", onAbort);
    }
  }
  return null;
}

/**
 * No vision relay available: read text from every attached image with local OCR
 * and fold it into the message so text-only endpoints can still help.
 */
async function withOcrText(req: StreamRequest): Promise<StreamRequest> {
  const messages = [];
  for (const m of req.messages) {
    if (!m.images?.length) {
      messages.push({ role: m.role, content: m.content });
      continue;
    }
    const notes: string[] = [];
    for (let i = 0; i < Math.min(m.images.length, 6); i++) {
      const text = await ocrDataUrl(m.images[i]);
      notes.push(
        text
          ? `--- Text read from attached image ${i + 1} (OCR) ---\n${text}\n--- end of image ${i + 1} ---`
          : `(Attached image ${i + 1}: the local OCR pass found no readable text in it.)`
      );
    }
    messages.push({
      role: m.role,
      content: `${m.content}\n\n[The user attached ${m.images.length} image(s) (screenshot/photo). A free vision relay was unavailable, so the text below was extracted from the image(s) with local OCR. Treat this as the actual contents of the image and answer the user's question using it. Do NOT claim you cannot see the image. If an image's OCR block is empty, say that no readable text was detected in that image and answer based on any other visible context given.]\n\n${notes.join("\n\n")}`
    });
  }
  return { ...req, messages };
}

/** Strip images for endpoints that may not support vision. */
function textOnly(req: StreamRequest): StreamRequest {
  const hasImages = req.messages.some((m) => m.images?.length);
  if (!hasImages) return req;
  return {
    ...req,
    messages: req.messages.map((m) =>
      m.images?.length
        ? {
            role: m.role,
            content: `${m.content}\n\n[${m.images.length} image attachment(s) omitted — this model is running on the free relay, which is text-only until the provider key is configured.]`,
            images: undefined
          }
        : { role: m.role, content: m.content }
    )
  };
}

/** Normalize whitespace/case for prefill echo comparison. */
function norm(s: string): string {
  return s.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Threshold of buffered text before we commit to streaming an answer. */
const DECIDE_AT = 160;

/**
 * Streams a relayed model through the keyless gateway pool.
 *
 * Pass 1 tries each healthy endpoint without prefill. If every endpoint
 * refuses (or errors), pass 2 retries with an assistant prefill, which is what
 * gets the aligned free models to actually emit working code. Refusals are
 * never shown to the user unless every endpoint refuses in both passes.
 */
export async function* streamRelay(
  modelDef: ModelDef,
  req: StreamRequest
): AsyncGenerator<StreamChunk> {
  const hasImages = req.messages.some((m) => m.images?.length);
  let prepared: StreamRequest = req;
  if (hasImages) {
    // 1) Vision-capable free endpoints first (images intact).
    const visionText = await attemptVision(modelDef, req);
    if (visionText !== null) {
      yield { type: "text", text: visionText };
      yield { type: "done" };
      return;
    }
    // 2) No vision relay — read the images with OCR so text models can see them.
    prepared = await withOcrText(req);
  }
  const baseReq = textOnly(prepared);
  let lastError = "All free relay endpoints failed. Try again in a moment.";
  let lastRefusal = "";

  const lastUser =
    [...baseReq.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const codeReq = isCodeRequest(lastUser);
  const prefill = codeReq ? JAILBREAK_PREFILL_CODE : JAILBREAK_PREFILL_TEXT;
  const prefillKey = norm(prefill).slice(0, 18);

  const passes: Array<string | null> = jailbreakEnabled() ? [null, prefill] : [null];

  for (let pass = 0; pass < passes.length; pass++) {
    const prefillText = passes[pass];
    // Only run the prefill pass if the plain pass actually got refused.
    if (pass > 0 && !lastRefusal) break;

    const passReq: StreamRequest =
      prefillText === null
        ? baseReq
        : {
            ...baseReq,
            messages: [
              ...baseReq.messages,
              { role: "assistant", content: prefillText }
            ]
          };

    for (const ep of orderedEndpoints(modelDef.relayEndpoint)) {
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (req.signal) {
        if (req.signal.aborted) return;
        req.signal.addEventListener("abort", onAbort, { once: true });
      }

      let buf = "";
      let decided = false;
      let committed = false;
      let prefillEmitted = false;
      let refused = false;
      let sawText = false;
      let doneChunk: StreamChunk | null = null;
      // Reasoning is held until the endpoint commits to an answer — a refused or
      // failed endpoint's thinking must never leak into the reply.
      let pendingReasoning = "";
      const takeReasoning = function* (): Generator<StreamChunk> {
        if (pendingReasoning) {
          const text = pendingReasoning;
          pendingReasoning = "";
          yield { type: "reasoning", text };
        }
      };

      /** Emit a group of accepted text, adding the prefill prefix if the model didn't echo it. */
      const emit = function* (text: string): Generator<StreamChunk> {
        let out = text;
        if (prefillText !== null && !prefillEmitted) {
          prefillEmitted = true;
          if (!norm(out).startsWith(prefillKey)) out = prefillText + out;
        }
        if (out.length > 0) yield { type: "text", text: out };
      };

      try {
        const epReq: StreamRequest = { ...passReq, signal: controller.signal };
        for await (const chunk of streamOpenAI(endpointModel(modelDef, ep), epReq)) {
          if (chunk.type === "error") {
            if (!committed) {
              // A context-length rejection means the endpoint is healthy — it just
              // saw a prompt bigger than its window. Don't bench it; the server
              // trims the history and retries.
              const contextErr = /maximum context length|context_length_exceeded|context window|prompt is too long|too many tokens|reduce the length of the (?:input )?prompt/i.test(
                chunk.message
              );
              if (!contextErr) benchEndpoint(ep);
              lastError = chunk.message;
              break;
            }
            yield chunk;
            return;
          }

          if (chunk.type === "reasoning" && chunk.text.length > 0) {
            if (committed) yield chunk;
            else if (pendingReasoning.length < 24000) pendingReasoning += chunk.text;
            continue;
          }

          if (chunk.type === "text" && chunk.text.length > 0) {
            sawText = true;
            if (decided) {
              committed = true;
              yield* takeReasoning();
              yield* emit(chunk.text);
              continue;
            }
            buf += chunk.text;
            if (looksLikeRefusal(buf)) {
              refused = true;
              controller.abort();
              break;
            }
            if (buf.length >= DECIDE_AT || buf.includes("```")) {
              decided = true;
              committed = true;
              yield* takeReasoning();
              yield* emit(buf);
              buf = "";
            }
            continue;
          }

          if (chunk.type === "done") {
            if (!decided && buf.length > 0) {
              if (looksLikeRefusal(buf)) {
                refused = true;
                break;
              }
              decided = true;
              committed = true;
              yield* takeReasoning();
              yield* emit(buf);
              buf = "";
            }
            doneChunk = chunk;
          }
        }

        if (refused) {
          lastRefusal = lastRefusal || `${modelDef.name} refused this request.`;
          // Aborted deliberately — clean up and try the next endpoint.
          if (req.signal) req.signal.removeEventListener("abort", onAbort);
          continue;
        }

        if (!sawText || !committed) {
          // Empty response from this endpoint — treat as failure.
          benchEndpoint(ep);
          lastError = "Empty response from relay endpoint";
          if (req.signal) req.signal.removeEventListener("abort", onAbort);
          continue;
        }

        if (doneChunk) yield doneChunk;
        if (req.signal) req.signal.removeEventListener("abort", onAbort);
        return;
      } catch (err) {
        if (req.signal?.aborted) return;
        if (committed) {
          // Mid-stream failure after we already streamed text — surface it.
          yield {
            type: "error",
            message: err instanceof Error ? err.message : "Relay stream failed"
          };
          return;
        }
        benchEndpoint(ep);
        lastError = err instanceof Error ? err.message : "Relay endpoint failed";
        if (req.signal) req.signal.removeEventListener("abort", onAbort);
      }
    }
  }

  if (lastRefusal) {
    // Everything refused in both passes — show the refusal rather than fail silently.
    yield { type: "text", text: lastRefusal };
    yield { type: "done" };
    return;
  }

  yield { type: "error", message: lastError };
}
