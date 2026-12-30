import type { ModelDef } from "../registry";
import type { StreamChunk, StreamRequest } from "../types";
import { readSSE } from "../sse";
import { acquireRelaySlot, noteRelayRetryAfter, parseRetryAfterSeconds } from "../relay-queue";

function isRelayTarget(baseUrl: string): boolean {
  // Only the keyless Pollinations host enforces the 45s per-network slot.
  return baseUrl.includes("pollinations");
}

/**
 * Streaming parser that splits `…` blocks (DeepSeek / Qwen / GPT-OSS
 * style) out of the content stream. Text inside the tags becomes a
 * `reasoning` chunk; everything else stays normal `text`.
 */
function createThinkSplitter() {
  const queue: StreamChunk[] = [];
  let state: "none" | "in" = "none";
  let buf = "";

  // Reasoning wrappers emitted in content by various open models.
  const PAIRS: Array<{ open: string; close: string }> = [
    { open: "<think>", close: "</think>" },
    { open: "<thinking>", close: "</thinking>" },
    { open: "<analysis>", close: "</analysis>" },
    { open: "<|channel|>analysis<|message|>", close: "<|end|>" }
  ];
  let activeClose = "</think>";

  const findOpen = (s: string): { idx: number; open: string; close: string } => {
    let best: { idx: number; open: string; close: string } | null = null;
    for (const p of PAIRS) {
      const idx = s.indexOf(p.open);
      if (idx >= 0 && (!best || idx < best.idx)) best = { idx, open: p.open, close: p.close };
    }
    return best || { idx: -1, open: "", close: "" };
  };
  const partialAny = (s: string): number => {
    let keep = 0;
    for (const p of PAIRS) keep = Math.max(keep, partialSuffix(s, p.open));
    return keep;
  };

  const partialSuffix = (s: string, tag: string): number => {
    for (let n = Math.min(tag.length - 1, s.length); n > 0; n--) {
      if (tag.startsWith(s.slice(-n))) return n;
    }
    return 0;
  };

  const feed = (text: string) => {
    buf += text;
    for (;;) {
      if (state === "none") {
        const found = findOpen(buf);
        if (found.idx === -1) {
          const keep = partialAny(buf);
          const out = buf.slice(0, buf.length - keep);
          buf = buf.slice(buf.length - keep);
          if (out) queue.push({ type: "text", text: out });
          return;
        }
        const before = buf.slice(0, found.idx);
        if (before) queue.push({ type: "text", text: before });
        buf = buf.slice(found.idx + found.open.length);
        activeClose = found.close;
        state = "in";
        // Drop a single leading newline right after the opening tag.
        if (buf.startsWith("\n")) buf = buf.slice(1);
      } else {
        let closeIdx = buf.indexOf(activeClose);
        // Harmony-style analysis channel ends with a final-channel marker.
        if (closeIdx === -1 && activeClose === "<|end|>") {
          const finalIdx = buf.indexOf("<|channel|>final");
          if (finalIdx >= 0) {
            const thought = buf.slice(0, finalIdx);
            if (thought) queue.push({ type: "reasoning", text: thought });
            const afterMarker = buf.indexOf("<|message|>", finalIdx);
            buf = afterMarker >= 0 ? buf.slice(afterMarker + "<|message|>".length) : "";
            state = "none";
            return;
          }
        }
        if (closeIdx === -1) {
          const keep = partialSuffix(buf, activeClose);
          const out = buf.slice(0, buf.length - keep);
          buf = buf.slice(buf.length - keep);
          if (out) queue.push({ type: "reasoning", text: out });
          return;
        }
        const thought = buf.slice(0, closeIdx);
        if (thought) queue.push({ type: "reasoning", text: thought });
        buf = buf.slice(closeIdx + activeClose.length);
        state = "none";
        if (buf.startsWith("\n")) buf = buf.slice(1);
      }
    }
  };

  const flush = () => {
    if (!buf) return;
    if (state === "in") {
      // Model never closed the tag — treat what's left as the answer so nothing
      // the user needed is lost inside "thinking".
      queue.push({ type: "text", text: buf });
    } else {
      queue.push({ type: "text", text: buf });
    }
    buf = "";
  };

  return {
    pushReasoning(text: string) {
      queue.push({ type: "reasoning", text });
    },
    pushContent: feed,
    flush,
    drain(): StreamChunk[] {
      return queue.splice(0, queue.length);
    }
  };
}

/**
 * Streams from any OpenAI-compatible /chat/completions endpoint.
 */
export async function* streamOpenAI(
  modelDef: ModelDef,
  req: StreamRequest
): AsyncGenerator<StreamChunk> {
  const apiKey = process.env[modelDef.envKey];
  const baseUrl = modelDef.baseUrl ?? process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
  const chatPath = modelDef.chatPath ?? "/chat/completions";
  const relay = isRelayTarget(baseUrl) && !apiKey;

  const messages = req.messages.map((m) => {
    if (m.images?.length && m.role === "user") {
      return {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...m.images.map((url) => ({
            type: "image_url" as const,
            // High detail keeps small UI / terminal text legible to vision models.
            image_url: { url, detail: "high" as const }
          }))
        ]
      };
    }
    return { role: m.role, content: m.content };
  });

  if (req.system) messages.unshift({ role: "system", content: req.system });

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;

  const requestBody = JSON.stringify({
    model: modelDef.apiModel ?? modelDef.id,
    messages,
    stream: true,
    temperature: req.temperature ?? 0.7,
    max_tokens: req.maxTokens ?? 4096
  });

  async function send(): Promise<Response> {
    return fetch(`${baseUrl}${chatPath}`, {
      method: "POST",
      headers,
      body: requestBody,
      signal: req.signal
    });
  }

  let res: Response;
  if (relay) {
    // Wait for our slot in the shared anonymous bucket (1 reply / 45s).
    const acquired = await acquireRelaySlot(req.signal);
    if (!acquired) return;
    res = await send();
    // Limit can still fire if another process on this network used the bucket.
    // The upstream tells us the exact wait — honor it once.
    if (res.status === 402 || res.status === 429) {
      const detail = await res.text().catch(() => "");
      if (detail.includes("FREE_LIMIT")) {
        const retrySec = parseRetryAfterSeconds(detail) ?? 46;
        noteRelayRetryAfter(retrySec);
        const acquiredAgain = await acquireRelaySlot(req.signal);
        if (!acquiredAgain) return;
        res = await send();
      } else {
        yield {
          type: "error",
          message: `Provider rate limit reached (HTTP ${res.status}). Try again in a moment.`
        };
        return;
      }
    }
  } else {
    res = await send();
  }

  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    let message = `Provider error ${res.status}: ${detail.slice(0, 300)}`;
    if (res.status === 402 && detail.includes("FREE_LIMIT")) {
      const retrySec = parseRetryAfterSeconds(detail);
      message = retrySec
        ? `Nexus Free relay is busy right now — try again in ${retrySec}s.`
        : "Nexus Free is rate-limited (1 reply per 45 seconds). Wait a moment and try again.";
    } else if (res.status === 429) {
      message = "Provider rate limit reached. Wait a moment and try again.";
    }
    yield { type: "error", message };
    return;
  }

  const splitter = createThinkSplitter();

  // Some gateways ignore stream:true and return a non-SSE JSON body instead.
  const contentType = res.headers.get("content-type") ?? "";
  if (!contentType.includes("text/event-stream")) {
    const text = await res.text().catch(() => "");
    try {
      const json = JSON.parse(text);
      const msg = json.choices?.[0]?.message;
      const reasoning =
        typeof msg?.reasoning_content === "string"
          ? msg.reasoning_content
          : typeof msg?.reasoning === "string"
            ? msg.reasoning
            : "";
      if (reasoning) splitter.pushReasoning(reasoning);
      const content = msg?.content;
      if (typeof content === "string" && content.length > 0) splitter.pushContent(content);
      splitter.flush();
      for (const c of splitter.drain()) yield c;
      if ((typeof content === "string" && content.length > 0) || reasoning) {
        const usage = json.usage
          ? { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens }
          : undefined;
        const finishReason = json.choices?.[0]?.finish_reason ?? undefined;
        yield { type: "done", usage, finishReason };
        return;
      }
      if (json.error) {
        const m = typeof json.error === "string" ? json.error : json.error?.message ?? "Provider error";
        yield { type: "error", message: String(m) };
        return;
      }
    } catch {
      if (text.trim()) yield { type: "text", text: text.slice(0, 20000) };
    }
    yield { type: "done" };
    return;
  }

  let finishReason: string | undefined;
  for await (const payload of readSSE(res.body)) {
    try {
      const json = JSON.parse(payload);
      const choice = json.choices?.[0];
      const delta = choice?.delta;
      const message = choice?.message;

      // Native reasoning fields used by DeepSeek, Qwen, Groq, OpenRouter, …
      const rDelta =
        typeof delta?.reasoning_content === "string"
          ? delta.reasoning_content
          : typeof delta?.reasoning === "string"
            ? delta.reasoning
            : "";
      if (rDelta.length > 0) splitter.pushReasoning(rDelta);

      if (typeof delta?.content === "string" && delta.content.length > 0) {
        splitter.pushContent(delta.content);
      }

      const rMsg =
        typeof message?.reasoning_content === "string"
          ? message.reasoning_content
          : typeof message?.reasoning === "string"
            ? message.reasoning
            : "";
      if (rMsg.length > 0 && rDelta.length === 0) splitter.pushReasoning(rMsg);

      const content = message?.content;
      if (typeof content === "string" && content.length > 0 && !delta?.content) {
        splitter.pushContent(content);
      }

      const fr = choice?.finish_reason;
      if (typeof fr === "string" && fr.length > 0) finishReason = fr;

      for (const c of splitter.drain()) yield c;

      if (json.usage) {
        splitter.flush();
        for (const c of splitter.drain()) yield c;
        yield {
          type: "done",
          usage: {
            promptTokens: json.usage.prompt_tokens,
            completionTokens: json.usage.completion_tokens
          },
          finishReason
        };
        return;
      }
    } catch {
      // ignore malformed keepalive frames
    }
  }
  splitter.flush();
  for (const c of splitter.drain()) yield c;
  yield { type: "done", finishReason };
}
