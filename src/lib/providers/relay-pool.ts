/**
 * Pool of keyless OpenAI-compatible gateways used for relayed models.
 * Ordered by quality/reliability; each is tried in turn, and an endpoint
 * that errors is benched briefly so later requests skip it.
 */

export interface RelayEndpoint {
  name: string;
  baseUrl: string;
  chatPath: string;
  model: string;
  /** env var holding an auth token, if the endpoint accepts one */
  envKey?: string;
  /** true = goes through the 45s-pollinations queue */
  pollinations?: boolean;
}

export const RELAY_ENDPOINTS: RelayEndpoint[] = [
  {
    name: "Vireonix",
    baseUrl: "https://vireonix.ai/v1",
    chatPath: "/chat/completions",
    model: "auto"
  },
  {
    name: "Kilo Gateway",
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    chatPath: "/chat/completions",
    model: "kilo-auto/free"
  },
  {
    name: "flm",
    baseUrl: "https://flm.stonech.at/v1",
    chatPath: "/chat/completions",
    model: "auto"
  },
  {
    name: "Free.ai",
    baseUrl: "https://api.free.ai/v1",
    chatPath: "/chat/completions",
    model: "mistral"
  },
  {
    name: "APIsFreeLLM",
    baseUrl: "https://api.apisfreellm.com/v1",
    chatPath: "/chat/completions",
    model: "free-ai"
  },
  {
    name: "APIAIFree",
    baseUrl: "https://api.apiaifree.com/v1",
    chatPath: "/chat/completions",
    model: "free-ai"
  },
  {
    name: "OVHcloud",
    baseUrl: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1",
    chatPath: "/chat/completions",
    model: "gpt-oss-20b"
  },
  {
    // Last resort: keyless classic Pollinations (1 reply / 45s, queued).
    name: "Pollinations",
    baseUrl: "https://text.pollinations.ai",
    chatPath: "/openai",
    model: "openai",
    envKey: "__NEXUS_RELAY__",
    pollinations: true
  }
];

/**
 * Keyless gateways/models that accept image input. Tried first when a chat
 * contains screenshots/photos; if all fail, the image is read with OCR instead.
 */
export const VISION_ENDPOINTS: RelayEndpoint[] = [
  {
    // Verified keyless + image-capable: responds fast and reads screen text.
    name: "Kilo Vision · Particle",
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    chatPath: "/chat/completions",
    model: "particle-ai/particle-1:free"
  },
  {
    name: "Kilo Vision · OpenRouter Free",
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    chatPath: "/chat/completions",
    model: "openrouter/free"
  },
  {
    // Upstream Nvidia safety screener intermittently returns 503; keep as backup.
    name: "Kilo Vision · Nemotron VL",
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    chatPath: "/chat/completions",
    model: "nvidia/nemotron-3.5-super-vl:free"
  },
  {
    name: "Kilo Vision · Nemotron Omni",
    baseUrl: "https://ai-gateway.kilo.ai/api/v1",
    chatPath: "/chat/completions",
    model: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning:free"
  }
];

const benchUntil = new Map<string, number>();
const BENCH_MS = 60_000;

export function isEndpointReady(ep: RelayEndpoint): boolean {
  return (benchUntil.get(ep.name) ?? 0) <= Date.now();
}

export function benchEndpoint(ep: RelayEndpoint): void {
  benchUntil.set(ep.name, Date.now() + BENCH_MS);
}

/** Endpoints to try for a request: healthy ones first, benched ones last.
 * An optional preferred endpoint (by name) is moved to the front. */
export function orderedEndpoints(prefer?: string): RelayEndpoint[] {
  const ready = RELAY_ENDPOINTS.filter(isEndpointReady);
  const benched = RELAY_ENDPOINTS.filter((e) => !isEndpointReady(e));
  const list = [...ready, ...benched];
  if (!prefer) return list;
  const idx = list.findIndex((e) => e.name === prefer);
  if (idx <= 0) return list;
  return [list[idx], ...list.slice(0, idx), ...list.slice(idx + 1)];
}
