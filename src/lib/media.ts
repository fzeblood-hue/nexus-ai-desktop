/**
 * Server-side image / video-frame generation pipeline.
 *
 * 1. Direct the scene: a frontier-class relay model (the same pool behind
 *    GPT-5 / Claude / Gemini in this app) rewrites the user's request into a
 *    rich, self-contained visual prompt, using conversation context to resolve
 *    vague asks like "pic of it".
 * 2. Paint the frames: ChatGPT's image model (`gpt-image-1` / `OPENAI_IMAGE_MODEL`)
 *    when an OPENAI_API_KEY is configured; otherwise Pollinations' keyed API
 *    (`POLLINATIONS_API_KEY`) with ChatGPT/Gemini-class models
 *    (`openai/gpt-image-2`, `openai/gpt-image-1-mini`,
 *    `google/gemini-nano-banana-2.1`, `google/gemini-3-pro-image`, …); finally
 *    Cloudflare Workers AI FLUX (free daily neurons) → GrexLabs keyless
 *    FLUX chain (free, 100 images/day) → OVHcloud SDXL → Pollinations
 *    Classic fallback (SANA).
 * 3. Storyboard video: multi-frame clips get per-frame shot direction
 *    (establishing → medium → close-up) so the browser renderer has real
 *    motion to pan through.
 */

import { acquireMediaSlot, noteMediaRetryAfter, parseMediaRetryAfter } from "./media-queue";
import { orderedEndpoints, benchEndpoint, type RelayEndpoint } from "./providers/relay-pool";

const IMAGE_ENDPOINT = "https://image.pollinations.ai/prompt";
const FETCH_TIMEOUT_MS = 60_000;
const ENHANCE_TIMEOUT_MS = 9_000;
const MAX_PROMPT = 1400;

export type MediaKind = "image" | "video";

export interface GenerateMediaOptions {
  prompt: string;
  kind: MediaKind;
  width: number;
  height: number;
  count: number;
  seed: number;
  /** Recent conversation text — lets the prompt director resolve "it"/"that". */
  context?: string;
  /** Set false to skip the LLM prompt director (faster, raw prompt). */
  enhance?: boolean;
}

export interface GeneratedMedia {
  images: string[];
  /** The prompt actually sent to the image model (after direction). */
  finalPrompt: string;
  /** The user's original prompt. */
  prompt: string;
  enhanced: boolean;
  provider: string;
}

function cleanPromptOutput(raw: string): string {
  return raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/```[a-z]*\s*/gi, "")
    .replace(/^["'`“”]+|["'`“”]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const ENHANCE_SYSTEM = `You are the art director behind a top-tier photorealistic image generation model (like ChatGPT's image generator). Rewrite the user's request into ONE rich, self-contained visual prompt for an image generation model.

Rules:
- Keep every concrete detail the user asked for: subject, who/what, brand, model number, colors, any text to render, style, composition, mood.
- REAL PRODUCTS: if the request names a real product, brand or model (e.g. "Redragon M730 gaming mouse", a specific phone, car, console, shoe), depict THAT EXACT product faithfully — its real silhouette, button layout, scroll wheel, RGB lighting zones, materials, logo placement and printed brand/model text. Describe the product from its actual design, not a generic version of the category, and never substitute a lookalike. Include the exact brand/model text in quotes if the logo or name is visible.
- For product shots, prefer clean studio photography: seamless background, controlled softbox key light, subtle accent rim light matching the product's RGB/color, crisp reflections, macro-level detail, 3/4 hero angle.
- If the request is vague or refers to earlier conversation ("pic of it", "make it cooler", "a picture of that"), use the conversation context to identify EXACTLY what to depict, and describe it fully.
- Add strong visual direction: subject and action, environment, lighting, camera angle and lens, color palette, mood, art style or medium, level of detail.
- Prefer clear, evocative description over keyword spam. No gibberish, no repeated words, no stray punctuation.
- Output ONLY the prompt — no quotes, no markdown, no "Here is your prompt", no preamble.
- One paragraph, roughly 60-130 words. Never mention that you are rewriting a prompt.`;

/** Non-streaming call to a relay endpoint — returns the assistant text. */
async function callRelayEndpoint(ep: RelayEndpoint, system: string, user: string): Promise<string> {
  const apiKey = ep.envKey && !ep.envKey.startsWith("__") ? process.env[ep.envKey] : undefined;
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${ep.baseUrl}${ep.chatPath}`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: ep.model,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user }
      ],
      stream: false,
      temperature: 0.85,
      max_tokens: 340
    }),
    signal: AbortSignal.timeout(ENHANCE_TIMEOUT_MS),
    cache: "no-store"
  });
  if (!res.ok) throw new Error(`relay ${ep.name} HTTP ${res.status}`);
  const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const text = cleanPromptOutput(String(json.choices?.[0]?.message?.content ?? ""));
  if (text.length < 25) throw new Error("empty prompt from relay");
  return text.slice(0, MAX_PROMPT);
}

/**
 * Rewrite the user's request into a professional image prompt using the
 * strongest relay models (raced in parallel, first good answer wins). Falls
 * back to the raw prompt + a quality suffix if every model fails.
 */
export async function directMediaPrompt(
  prompt: string,
  kind: MediaKind,
  context?: string
): Promise<{ prompt: string; enhanced: boolean }> {
  const original = prompt.trim().slice(0, MAX_PROMPT);
  const ctx = (context ?? "").trim().slice(0, 2000);
  const userMsg =
    `Request: ${original}` +
    (ctx ? `\n\nConversation context (use it to understand what the user is referring to):\n${ctx}` : "") +
    `\n\nWhat should be generated: ${
      kind === "video"
        ? "a cinematic short video clip — describe one scene with 2-3 progressing beats (what happens first, then next) so keyframes can animate"
        : "a single still image"
    }`;

  const endpoints = orderedEndpoints()
    .filter((e) => !e.pollinations)
    .slice(0, 4);

  const attempts = endpoints.map(async (ep) => {
    try {
      return await callRelayEndpoint(ep, ENHANCE_SYSTEM, userMsg);
    } catch (e) {
      benchEndpoint(ep);
      throw e;
    }
  });

  try {
    const best = await Promise.any(attempts);
    return { prompt: best, enhanced: true };
  } catch {
    const suffix =
      kind === "video"
        ? "cinematic film still, dramatic lighting, rich color grading, 16:9 composition, sharp focus, high detail"
        : "photorealistic product studio shot, exact real-world design, crisp focus, softbox lighting, high detail";
    return { prompt: `${original}, ${suffix}`, enhanced: false };
  }
}

/** Per-frame shot direction so multi-frame video clips progress like a sequence. */
function frameDirection(kind: MediaKind, index: number, count: number): string {
  if (kind !== "video") {
    return "high quality detailed image, sharp focus, professional lighting, rich color";
  }
  if (count <= 1) {
    return "cinematic film still, dramatic lighting, rich color grading, 16:9 composition, sharp focus";
  }
  if (index === 0) {
    return "cinematic film still, wide establishing shot, dramatic lighting, rich color grading, 16:9 composition";
  }
  if (index === count - 1) {
    return "cinematic film still, close-up detail shot, shallow depth of field, dramatic lighting, rich color grading, 16:9 composition";
  }
  return "cinematic film still, medium shot, subject in motion, dramatic lighting, rich color grading, 16:9 composition";
}

async function requestPollinations(
  prompt: string,
  width: number,
  height: number,
  seed: number,
  model: string
): Promise<Response> {
  const url =
    `${IMAGE_ENDPOINT}/${encodeURIComponent(prompt)}` +
    `?width=${width}&height=${height}&seed=${seed}&nologo=true&model=${model}`;
  return fetch(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    cache: "no-store"
  });
}

function pickOpenAISize(width: number, height: number): string {
  if (height > width * 1.15) return "1024x1536";
  if (width > height * 1.15) return "1536x1024";
  return "1024x1024";
}

/** ChatGPT's image generator (gpt-image-1) — used when OPENAI_API_KEY is set. */
async function tryOpenAIImage(prompt: string, width: number, height: number): Promise<string | null> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const base = process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1";
  const model = process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-1";
  try {
    const res = await fetch(`${base}/images/generations`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        prompt,
        size: pickOpenAISize(width, height),
        quality: process.env.OPENAI_IMAGE_QUALITY?.trim() || "high",
        n: 1
      }),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store"
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
    const item = json.data?.[0];
    if (item?.b64_json) return `data:image/png;base64,${item.b64_json}`;
    if (item?.url) {
      const img = await fetch(item.url, { signal: AbortSignal.timeout(30_000) });
      if (!img.ok) return null;
      const ct = img.headers.get("content-type") ?? "image/png";
      const buf = Buffer.from(await img.arrayBuffer());
      if (buf.length === 0) return null;
      return `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`;
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchPollinationsFrame(
  prompt: string,
  width: number,
  height: number,
  seed: number
): Promise<string> {
  // Serialize and space out image generations lightly.
  await acquireMediaSlot();
  let res = await requestPollinations(prompt, width, height, seed, "flux");

  if (res.status === 402) {
    const detail = await res.text().catch(() => "");
    const retryAfter = parseMediaRetryAfter(detail) ?? 47;
    noteMediaRetryAfter(retryAfter);
    await acquireMediaSlot();
    res = await requestPollinations(prompt, width, height, seed, "flux");
    if (res.status === 402) {
      const detail2 = await res.text().catch(() => "");
      const again = parseMediaRetryAfter(detail2) ?? retryAfter;
      throw new Error(`Image gallery is busy — try again in about ${again}s.`);
    }
  }

  if (!res.ok) {
    // FLUX failed — try the faster TURBO model once before giving up.
    res = await requestPollinations(prompt, width, height, seed, "turbo");
  }

  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Image gateway returned ${res.status}${text ? `: ${text.slice(0, 180)}` : ""}`);
  }
  const contentType = res.headers.get("content-type") ?? "image/jpeg";
  if (!contentType.startsWith("image/")) {
    throw new Error("Image gateway returned a non-image response");
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error("Image gateway returned an empty body");
  return `data:${contentType.split(";")[0]};base64,${buf.toString("base64")}`;
}

/**
 * ChatGPT / Gemini-class image models through Pollinations' keyed API
 * (https://gen.pollinations.ai/image/...). Needs POLLINATIONS_API_KEY (sk_…).
 * Tries the best model first and falls through on 4xx / quota errors.
 */
const POLLEN_IMAGE_MODELS = [
  "openai/gpt-image-2",
  "openai/gpt-image-1-mini",
  "google/gemini-nano-banana-2.1",
  "google/gemini-3-pro-image",
  "black-forest-labs/flux.2-max"
];

async function tryPollinationsKeyedImage(
  prompt: string,
  width: number,
  height: number,
  seed: number
): Promise<{ src: string; model: string } | null> {
  const key = (process.env.POLLINATIONS_API_KEY || process.env.NEXUS_RELAY_API_KEY || "").trim();
  if (!key) return null;
  const preferred = process.env.POLLINATIONS_IMAGE_MODEL?.trim();
  const models = preferred
    ? [preferred, ...POLLEN_IMAGE_MODELS.filter((m) => m !== preferred)]
    : POLLEN_IMAGE_MODELS;
  for (const model of models) {
    try {
      const url =
        `https://gen.pollinations.ai/image/${encodeURIComponent(prompt)}` +
        `?model=${encodeURIComponent(model)}&width=${width}&height=${height}&seed=${seed}&nologo=true`;
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(90_000),
        cache: "no-store"
      });
      if (!res.ok) continue;
      const ct = res.headers.get("content-type") ?? "";
      if (!ct.startsWith("image/")) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length === 0) continue;
      return { src: `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`, model };
    } catch {
      // try the next model
    }
  }
  return null;
}

/**
 * Cloudflare Workers AI — free daily tier with FLUX and Leonardo class image
 * models. Needs CLOUDFLARE_ACCOUNT_ID + CLOUDFLARE_API_TOKEN (Workers AI Run
 * permission). Tries the strongest model first and falls through.
 */
// Free tier = 10,000 neurons/day. Order is cheapest-good first:
// flux-2-klein-4b ~104, flux-1-schnell ~172, flux-2-klein-9b ~1,400,
// lucid-origin ~2,500+, flux-2-dev ~3,750 neurons per 1024px image.
const CF_IMAGE_MODELS = [
  "@cf/black-forest-labs/flux-2-klein-4b",
  "@cf/black-forest-labs/flux-1-schnell",
  "@cf/black-forest-labs/flux-2-klein-9b",
  "@cf/leonardo/lucid-origin",
  "@cf/black-forest-labs/flux-2-dev"
];

// When Workers AI answers 429 (daily neuron allocation used up) skip calling it
// until the quota resets at 00:00 UTC instead of retrying every model/image.
let cfQuotaResetAt = 0;
function nextUtcMidnight(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
}

const CF_OAUTH_CLIENT_ID = "54d11594-84e4-41aa-b438-e81b8fa78ee7";

/**
 * Wrangler OAuth tokens expire hourly. When CLOUDFLARE_REFRESH_TOKEN is set,
 * mint a fresh access token and persist the rotated pair back into .env.
 */
async function refreshCloudflareToken(): Promise<string | null> {
  const refresh = process.env.CLOUDFLARE_REFRESH_TOKEN?.trim();
  if (!refresh) return null;
  try {
    const res = await fetch("https://dash.cloudflare.com/oauth2/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: CF_OAUTH_CLIENT_ID,
        refresh_token: refresh
      }).toString(),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store"
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
    };
    if (!json.access_token) return null;
    process.env.CLOUDFLARE_API_TOKEN = json.access_token;
    if (json.refresh_token) process.env.CLOUDFLARE_REFRESH_TOKEN = json.refresh_token;
    try {
      const fs = await import("node:fs/promises");
      const path = await import("node:path");
      const envPath = path.join(process.cwd(), ".env");
      let text = await fs.readFile(envPath, "utf8");
      text = text.replace(/^CLOUDFLARE_API_TOKEN=.*$/m, `CLOUDFLARE_API_TOKEN=${json.access_token}`);
      if (json.refresh_token) {
        text = text.replace(/^CLOUDFLARE_REFRESH_TOKEN=.*$/m, `CLOUDFLARE_REFRESH_TOKEN=${json.refresh_token}`);
      }
      await fs.writeFile(envPath, text, "utf8");
    } catch {
      // best-effort persistence only
    }
    return json.access_token;
  } catch {
    return null;
  }
}

async function tryCloudflareImage(
  prompt: string,
  width: number,
  height: number,
  seed: number
): Promise<{ src: string; model: string } | null> {
  const account = process.env.CLOUDFLARE_ACCOUNT_ID?.trim();
  let token = process.env.CLOUDFLARE_API_TOKEN?.trim();
  if (!account || !token) return null;
  if (cfQuotaResetAt && Date.now() < cfQuotaResetAt) return null;
  const preferred = process.env.CLOUDFLARE_IMAGE_MODEL?.trim();
  const models = preferred
    ? [preferred, ...CF_IMAGE_MODELS.filter((m) => m !== preferred)]
    : CF_IMAGE_MODELS;
  // Workers AI image models take fixed aspect ratios; pick the closest one so
  // the output fills the frame cleanly.
  const cfW = height > width * 1.15 ? 768 : width > height * 1.15 ? 1024 : 1024;
  const cfH = height > width * 1.15 ? 1024 : width > height * 1.15 ? 576 : 1024;
  let refreshed = false;
  for (const model of models) {
    try {
      // flux-2-dev and flux-2-klein only accept multipart form data; schnell
      // and lucid-origin take a JSON body with just the prompt.
      const isFlux2 = model.includes("flux-2-dev") || model.includes("flux-2-klein");
      let body: BodyInit;
      const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
      if (isFlux2) {
        const form = new FormData();
        form.append("prompt", prompt);
        form.append("width", String(cfW));
        form.append("height", String(cfH));
        body = form;
      } else {
        headers["Content-Type"] = "application/json";
        body = JSON.stringify({ prompt });
      }
      const res = await fetch(
        `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
        {
          method: "POST",
          headers,
          body,
          signal: AbortSignal.timeout(90_000),
          cache: "no-store"
        }
      );
      if ((res.status === 401 || res.status === 403) && !refreshed) {
        refreshed = true;
        const next = await refreshCloudflareToken();
        if (next) {
          token = next;
          // retry this model with the fresh token on the next pass
          const retryHeaders: Record<string, string> = { Authorization: `Bearer ${token}` };
          let retryBody: BodyInit;
          if (isFlux2) {
            const form = new FormData();
            form.append("prompt", prompt);
            form.append("width", String(cfW));
            form.append("height", String(cfH));
            retryBody = form;
          } else {
            retryHeaders["Content-Type"] = "application/json";
            retryBody = JSON.stringify({ prompt });
          }
          const retry = await fetch(
            `https://api.cloudflare.com/client/v4/accounts/${account}/ai/run/${model}`,
            {
              method: "POST",
              headers: retryHeaders,
              body: retryBody,
              signal: AbortSignal.timeout(90_000),
              cache: "no-store"
            }
          );
          if (retry.status === 429) {
            cfQuotaResetAt = nextUtcMidnight();
            continue;
          }
          if (!retry.ok) continue;
          const parsed = await parseCloudflareImageResponse(retry, model);
          if (parsed) return parsed;
          continue;
        }
        continue;
      }
      if (res.status === 429) {
        cfQuotaResetAt = nextUtcMidnight();
        continue;
      }
      if (!res.ok) continue;
      const parsed = await parseCloudflareImageResponse(res, model);
      if (parsed) return parsed;
      continue;
    } catch {
      // try the next model
    }
  }
  return null;
}

async function parseCloudflareImageResponse(
  res: Response,
  model: string
): Promise<{ src: string; model: string } | null> {
  try {
      const ct = res.headers.get("content-type") ?? "";
      if (ct.startsWith("image/")) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length === 0) return null;
        return { src: `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`, model };
      }
      const json = (await res.json()) as {
        success?: boolean;
        result?: { image?: string } | string;
      };
      const b64 =
        typeof json.result === "string"
          ? json.result
          : typeof json.result?.image === "string"
            ? json.result.image
            : "";
      if (!b64 || b64.length < 100) return null;
      const mime = b64.startsWith("/9j/") ? "image/jpeg" : "image/png";
      return { src: `data:${mime};base64,${b64}`, model };
  } catch {
    return null;
  }
}

/**
 * OVHcloud AI Endpoints (keyless, free) — Stable Diffusion XL. Same gateway
 * already used by the chat relay pool, so it works with no API key. Used as a
 * watermark-free backup when Cloudflare's daily quota is exhausted.
 */
let ovhBenchUntil = 0;
async function tryOvhImage(
  prompt: string
): Promise<{ src: string; model: string } | null> {
  if (Date.now() < ovhBenchUntil) return null;
  try {
    const res = await fetch("https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/images/generations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "stable-diffusion-xl-base-v10",
        prompt,
        size: "1024x1024",
        n: 1,
        response_format: "b64_json"
      }),
      signal: AbortSignal.timeout(90_000),
      cache: "no-store"
    });
    if (res.status === 429) {
      ovhBenchUntil = Date.now() + 60_000;
      return null;
    }
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: Array<{ b64_json?: string; url?: string }> };
    const b64 = json.data?.[0]?.b64_json;
    if (!b64 || b64.length < 100) return null;
    return { src: `data:image/png;base64,${b64}`, model: "stable-diffusion-xl" };
  } catch {
    return null;
  }
}

/**
 * GrexLabs image API — free, keyless, OpenAI-compatible FLUX chain
 * (ai-draw → freeapi → a0 → seinari). No signup, ~100 images/day per IP
 * (60/min, 20/10s). Keeps image generation on a FLUX-class model while the
 * Cloudflare Workers AI daily quota is spent.
 */
const GREX_HOST = "https://www.grexlabs.in";
const GREX_MODELS = ["flux-dev", "flux", "quality", "fast"];
const GREX_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
let grexBenchUntil = 0;

function grexMime(b64: string): string {
  if (b64.startsWith("iVBOR")) return "image/png";
  if (b64.startsWith("/9j/")) return "image/jpeg";
  if (b64.startsWith("UklGR")) return "image/webp";
  if (b64.startsWith("R0lGOD")) return "image/gif";
  return "image/png";
}

async function tryGrexImage(
  prompt: string,
  width: number,
  height: number
): Promise<{ src: string; model: string } | null> {
  if (Date.now() < grexBenchUntil) return null;
  const w = Math.min(2048, Math.max(256, Math.round(width)));
  const h = Math.min(2048, Math.max(256, Math.round(height)));
  const preferred = process.env.GREX_IMAGE_MODEL?.trim();
  const models = preferred
    ? [preferred, ...GREX_MODELS.filter((m) => m !== preferred)]
    : GREX_MODELS;
  for (const model of models) {
    try {
      const res = await fetch(`${GREX_HOST}/api/v1/images/generations`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "User-Agent": GREX_UA,
          Origin: GREX_HOST,
          Referer: `${GREX_HOST}/image-api`
        },
        body: JSON.stringify({
          prompt,
          n: 1,
          size: `${w}x${h}`,
          model,
          response_format: "b64_json"
        }),
        signal: AbortSignal.timeout(180_000),
        cache: "no-store"
      });
      if (res.status === 429) {
        const ra = Number(res.headers.get("retry-after"));
        grexBenchUntil = Date.now() + (Number.isFinite(ra) && ra > 0 ? ra * 1000 : 60_000);
        return null;
      }
      if (!res.ok) continue;
      const json = (await res.json()) as {
        data?: Array<{ b64_json?: string; url?: string }>;
      };
      const item = json.data?.[0];
      const b64 = item?.b64_json;
      if (b64 && b64.length > 100) {
        return { src: `data:${grexMime(b64)};base64,${b64}`, model: `grex/${model}` };
      }
      if (item?.url) {
        const img = await fetch(item.url, {
          signal: AbortSignal.timeout(60_000),
          cache: "no-store"
        });
        if (!img.ok) continue;
        const ct = img.headers.get("content-type") ?? "";
        if (!ct.startsWith("image/")) continue;
        const buf = Buffer.from(await img.arrayBuffer());
        if (buf.length === 0) continue;
        return {
          src: `data:${ct.split(";")[0]};base64,${buf.toString("base64")}`,
          model: `grex/${model}`
        };
      }
      continue;
    } catch {
      // try the next model / fall through to the next provider
    }
  }
  return null;
}

async function fetchFrame(
  prompt: string,
  width: number,
  height: number,
  seed: number
): Promise<{ src: string; provider: string }> {
  const openai = await tryOpenAIImage(prompt, width, height);
  if (openai) {
    return { src: openai, provider: process.env.OPENAI_IMAGE_MODEL?.trim() || "gpt-image-1" };
  }
  const pollen = await tryPollinationsKeyedImage(prompt, width, height, seed);
  if (pollen) return { src: pollen.src, provider: pollen.model };
  const grex = await tryGrexImage(prompt, width, height);
  if (grex) return { src: grex.src, provider: grex.model };
  const cf = await tryCloudflareImage(prompt, width, height, seed);
  if (cf) return { src: cf.src, provider: cf.model };
  const ovh = await tryOvhImage(prompt);
  if (ovh) return { src: ovh.src, provider: ovh.model };
  const src = await fetchPollinationsFrame(prompt, width, height, seed);
  return { src, provider: "sana" };
}

/**
 * Enhance the prompt (unless disabled), then generate `count` frames.
 * Returns data URLs ready to attach or stream back to the client.
 */
export async function generateMedia(opts: GenerateMediaOptions): Promise<GeneratedMedia> {
  const { kind, width, height, count, seed } = opts;
  const original = opts.prompt.trim();
  let finalPrompt = original;
  let enhanced = false;

  if (opts.enhance !== false) {
    const directed = await directMediaPrompt(original, kind, opts.context);
    finalPrompt = directed.prompt;
    enhanced = directed.enhanced;
  }

  const images: string[] = [];
  let provider = "flux";
  let lastError: string | null = null;
  for (let i = 0; i < count; i++) {
    const framePrompt = `${finalPrompt}. ${frameDirection(kind, i, count)}`;
    try {
      const frame = await fetchFrame(framePrompt, width, height, seed + i);
      images.push(frame.src);
      provider = frame.provider;
    } catch (err) {
      lastError = err instanceof Error ? err.message : "Generation failed";
      if (images.length > 0) break;
    }
  }

  if (images.length === 0) {
    throw new Error(lastError ?? "Generation failed");
  }

  return { images, finalPrompt, prompt: original, enhanced, provider };
}
