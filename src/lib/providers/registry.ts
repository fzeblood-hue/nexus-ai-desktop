export type ProviderId =
  | "openai"
  | "google"
  | "anthropic"
  | "xai"
  | "deepseek"
  | "mistral"
  | "meta"
  | "qwen"
  | "cohere"
  | "perplexity"
  | "groq"
  | "nvidia"
  | "huggingface"
  | "ollama"
  | "free";

export type Capability =
  | "chat"
  | "vision"
  | "tools"
  | "streaming"
  | "long-context";

/** Free-access classification shown on the Models page and enforced by FREE MODE. */
export type FreeBadge = "free" | "free-local" | "free-limited" | "free-trial" | "paid";

export interface FreeTier {
  /** Free tier without a card; when `trial` is true the credits are promotional. */
  trial?: boolean;
  /** What makes the access free. */
  basis: string;
  /** Honest caveat shown next to the badge. */
  limitations: string;
}

export interface FreeAccessInfo {
  badge: FreeBadge;
  label: string;
  basis: string;
  limitations: string;
  /** True when the badge reflects a running local model / local runtime. */
  local: boolean;
  /** Free Mode refuses paid and promotional-trial access. */
  blockedInFreeMode: boolean;
}

export interface ModelDef {
  id: string; // provider-native model identifier
  provider: ProviderId;
  name: string;
  description: string;
  capabilities: Capability[];
  contextWindow?: number;
  pricing?: { inputPer1M?: number; outputPer1M?: number; currency: string };
  /** transport family used to talk to the provider */
  adapter: "openai" | "anthropic" | "google" | "cohere";
  /** env var that must be present for this provider to be live */
  envKey: string;
  /** OpenAI-compatible base URL, if adapter === "openai" */
  baseUrl?: string;
  /** Override path appended to baseUrl for chat completions (default /chat/completions) */
  chatPath?: string;
  /** Provider-side model name when it differs from the registry id */
  apiModel?: string;
  /** Free models: name of the relay endpoint to try first (see relay-pool.ts) */
  relayEndpoint?: string;
  /** Genuine no-cost access route for this model (free tier / free endpoints). */
  freeTier?: FreeTier;
  /** Runs on the user's own machine (Ollama). */
  local?: boolean;
  /** Ollama tag, when provider === "ollama" (e.g. "qwen3.5:4b"). */
  ollamaTag?: string;
}

export interface ProviderDef {
  id: ProviderId;
  name: string;
  envKey: string;
  docsUrl: string;
  description: string;
}

export const PROVIDERS: ProviderDef[] = [
  { id: "free", name: "Nexus Free", envKey: "NEXUS_FREE_DISABLED", docsUrl: "https://pollinations.ai", description: "Keyless free gateway model — always available, no API key needed." },
  { id: "openai", name: "OpenAI", envKey: "OPENAI_API_KEY", docsUrl: "https://platform.openai.com/docs", description: "GPT models and o-series reasoning." },
  { id: "google", name: "Google", envKey: "GOOGLE_API_KEY", docsUrl: "https://ai.google.dev/docs", description: "Gemini multimodal models." },
  { id: "anthropic", name: "Anthropic", envKey: "ANTHROPIC_API_KEY", docsUrl: "https://docs.anthropic.com", description: "Claude models." },
  { id: "xai", name: "xAI", envKey: "XAI_API_KEY", docsUrl: "https://docs.x.ai", description: "Grok models." },
  { id: "deepseek", name: "DeepSeek", envKey: "DEEPSEEK_API_KEY", docsUrl: "https://api-docs.deepseek.com", description: "DeepSeek chat and reasoning." },
  { id: "mistral", name: "Mistral", envKey: "MISTRAL_API_KEY", docsUrl: "https://docs.mistral.ai", description: "Mistral open and commercial models." },
  { id: "meta", name: "Meta", envKey: "TOGETHER_API_KEY", docsUrl: "https://docs.together.ai", description: "Llama models via Together AI." },
  { id: "qwen", name: "Qwen", envKey: "QWEN_API_KEY", docsUrl: "https://dashscope.aliyuncs.com/docs", description: "Alibaba Qwen models via DashScope." },
  { id: "cohere", name: "Cohere", envKey: "COHERE_API_KEY", docsUrl: "https://docs.cohere.com", description: "Command models." },
  { id: "perplexity", name: "Perplexity", envKey: "PERPLEXITY_API_KEY", docsUrl: "https://docs.perplexity.ai", description: "Sonar models with live web search." },
  { id: "groq", name: "Groq", envKey: "GROQ_API_KEY", docsUrl: "https://console.groq.com/docs", description: "Ultra-fast Llama and GPT-OSS inference." },
  { id: "nvidia", name: "NVIDIA NIM", envKey: "NVIDIA_API_KEY", docsUrl: "https://build.nvidia.com", description: "Nemotron and open models on NVIDIA's free prototyping endpoints (rate limited)." },
  { id: "huggingface", name: "Hugging Face", envKey: "HF_TOKEN", docsUrl: "https://huggingface.co/docs/inference-providers", description: "Open-weight community models via the Hugging Face Inference Providers router (free monthly credits)." },
  { id: "ollama", name: "Ollama (Local)", envKey: "OLLAMA_BASE_URL", docsUrl: "https://ollama.com", description: "Free local inference on your own computer — no API fees, runs offline." }
];

export const MODELS: ModelDef[] = [
  // ---- Keyless free gateway (no API key needed) ----
  {
    id: "nexus-free", provider: "free", name: "Nexus Free (Nemotron)", adapter: "openai", envKey: "NEXUS_FREE_DISABLED",
    baseUrl: "https://text.pollinations.ai", chatPath: "/openai", apiModel: "openai",
    relayEndpoint: "Kilo Gateway",
    description: "Free keyless model powered by Nemotron — works out of the box.",
    capabilities: ["chat", "streaming"],
    contextWindow: 128000, pricing: { inputPer1M: 0, outputPer1M: 0, currency: "USD" }
  },
  {
    id: "nexus-free-gptoss", provider: "free", name: "Nexus Free (GPT-OSS 120B)", adapter: "openai", envKey: "NEXUS_FREE_DISABLED",
    baseUrl: "https://text.pollinations.ai", chatPath: "/openai", apiModel: "openai",
    relayEndpoint: "OVHcloud",
    description: "Free keyless GPT-OSS model — fast, strong at code and reasoning.",
    capabilities: ["chat", "streaming", "tools"],
    contextWindow: 128000, pricing: { inputPer1M: 0, outputPer1M: 0, currency: "USD" }
  },
  {
    id: "nexus-free-mistral", provider: "free", name: "Nexus Free (Mistral)", adapter: "openai", envKey: "NEXUS_FREE_DISABLED",
    baseUrl: "https://text.pollinations.ai", chatPath: "/openai", apiModel: "openai",
    relayEndpoint: "Free.ai",
    description: "Free keyless Mistral model — concise, good for everyday questions.",
    capabilities: ["chat", "streaming"],
    contextWindow: 128000, pricing: { inputPer1M: 0, outputPer1M: 0, currency: "USD" }
  },
  {
    id: "nexus-free-llama", provider: "free", name: "Nexus Free (Llama 3.3)", adapter: "openai", envKey: "NEXUS_FREE_DISABLED",
    baseUrl: "https://text.pollinations.ai", chatPath: "/openai", apiModel: "openai",
    relayEndpoint: "flm",
    description: "Free keyless Llama 3.3 70B — open-weight workhorse.",
    capabilities: ["chat", "streaming"],
    contextWindow: 128000, pricing: { inputPer1M: 0, outputPer1M: 0, currency: "USD" }
  },
  {
    id: "nexus-free-fast", provider: "free", name: "Nexus Free (Fast)", adapter: "openai", envKey: "NEXUS_FREE_DISABLED",
    baseUrl: "https://text.pollinations.ai", chatPath: "/openai", apiModel: "openai",
    relayEndpoint: "Vireonix",
    description: "Free keyless fastest endpoint — lowest latency for short answers.",
    capabilities: ["chat", "streaming"],
    contextWindow: 32000, pricing: { inputPer1M: 0, outputPer1M: 0, currency: "USD" }
  },
  // ---- OpenAI ----
  {
    id: "gpt-5", provider: "openai", name: "GPT-5", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "OpenAI's flagship reasoning model — strongest coding and agent tasks.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 400000, pricing: { inputPer1M: 1.25, outputPer1M: 10, currency: "USD" }
  },
  {
    id: "gpt-5-mini", provider: "openai", name: "GPT-5 mini", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "Small, fast, affordable GPT-5 for everyday work.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 400000, pricing: { inputPer1M: 0.25, outputPer1M: 2, currency: "USD" }
  },
  {
    id: "gpt-4.1", provider: "openai", name: "GPT-4.1", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "GPT-4.1 — huge context, excellent instruction following.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1047576, pricing: { inputPer1M: 2, outputPer1M: 8, currency: "USD" }
  },
  {
    id: "gpt-4.1-mini", provider: "openai", name: "GPT-4.1 mini", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "Fast, cheap GPT-4.1 with a 1M context window.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1047576, pricing: { inputPer1M: 0.4, outputPer1M: 1.6, currency: "USD" }
  },
  {
    id: "gpt-4o", provider: "openai", name: "GPT-4o", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "Flagship multimodal model — fast, strong reasoning.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 2.5, outputPer1M: 10, currency: "USD" }
  },
  {
    id: "gpt-4o-mini", provider: "openai", name: "GPT-4o mini", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "Cheap, fast multimodal model for everyday tasks.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 0.15, outputPer1M: 0.6, currency: "USD" }
  },
  {
    id: "o3", provider: "openai", name: "o3", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "OpenAI's o3 reasoning model — deep chains of thought.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 2, outputPer1M: 8, currency: "USD" }
  },
  {
    id: "o4-mini", provider: "openai", name: "o4-mini", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "Fast reasoning model for math and code.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 1.1, outputPer1M: 4.4, currency: "USD" }
  },
  {
    id: "o1-mini", provider: "openai", name: "o1-mini", adapter: "openai", envKey: "OPENAI_API_KEY",
    description: "Reasoning model tuned for code and math.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 1.1, outputPer1M: 4.4, currency: "USD" }
  },
  // ---- Google ----
  {
    id: "gemini-3.8-flash", provider: "google", name: "Gemini 3.8 Flash", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Google's current Flash model — agentic coding with a 1M context and a free AI Studio tier.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.75, outputPer1M: 3.75, currency: "USD" },
    freeTier: {
      basis: "Google AI Studio free tier (free-of-charge input and output tokens)",
      limitations: "Needs a free GOOGLE_API_KEY. Free-tier rate limits are per project and not guaranteed (community readings ~5 RPM / 20 RPD); prompts may be used to improve Google products; paid billing upgrades to full limits."
    }
  },
  {
    id: "gemini-3.5-flash-lite", provider: "google", name: "Gemini 3.5 Flash-Lite", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "High-throughput Gemini with a free AI Studio tier and generous daily allowance.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.3, outputPer1M: 2.5, currency: "USD" },
    freeTier: {
      basis: "Google AI Studio free tier (free-of-charge input and output tokens)",
      limitations: "Needs a free GOOGLE_API_KEY. Free-tier limits are set per project and can change (community readings ~15 RPM / 500 RPD); prompts may be used to improve Google products."
    }
  },
  {
    id: "gemini-3.6-flash", provider: "google", name: "Gemini 3.6 Flash", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Previous-generation Gemini Flash — still free-tier eligible.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.75, outputPer1M: 3.75, currency: "USD" },
    freeTier: {
      basis: "Google AI Studio free tier (free-of-charge input and output tokens)",
      limitations: "Needs a free GOOGLE_API_KEY. Low free-tier daily request cap (community readings ~5 RPM / 20 RPD); prompts may be used to improve Google products."
    }
  },
  {
    id: "gemini-3.1-flash-lite", provider: "google", name: "Gemini 3.1 Flash-Lite", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Lightweight Gemini Flash-Lite with a free AI Studio tier (500 requests/day class).",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.25, outputPer1M: 1.5, currency: "USD" },
    freeTier: {
      basis: "Google AI Studio free tier (free-of-charge input and output tokens)",
      limitations: "Needs a free GOOGLE_API_KEY. Free-tier limits are per-project and can change; prompts may be used to improve Google products."
    }
  },
  {
    id: "gemini-2.5-pro", provider: "google", name: "Gemini 2.5 Pro", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Google's 2.5 flagship — deprecated Dec 2026, API auto-routes to Gemini 3.8 Flash at its paid rates.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 1.25, outputPer1M: 10, currency: "USD" }
  },
  {
    id: "gemini-2.5-flash", provider: "google", name: "Gemini 2.5 Flash", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Legacy 2.5 Flash — deprecated Dec 2026, requests route to Gemini 3.5 Flash-Lite. Use gemini-3.8-flash instead.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.3, outputPer1M: 2.5, currency: "USD" }
  },
  {
    id: "gemini-2.0-flash", provider: "google", name: "Gemini 2.0 Flash (legacy)", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Legacy multimodal Gemini. Prefer the Gemini 3.x Flash models.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.1, outputPer1M: 0.4, currency: "USD" }
  },
  {
    id: "gemini-1.5-pro", provider: "google", name: "Gemini 1.5 Pro", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "High-quality multimodal model with 2M context.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 2097152, pricing: { inputPer1M: 1.25, outputPer1M: 5, currency: "USD" }
  },
  // ---- Anthropic ----
  {
    id: "claude-opus-4-1", provider: "anthropic", name: "Claude Opus 4.1", adapter: "anthropic", envKey: "ANTHROPIC_API_KEY",
    description: "Anthropic's most powerful model — best for complex coding and agents.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 15, outputPer1M: 75, currency: "USD" }
  },
  {
    id: "claude-sonnet-4-5", provider: "anthropic", name: "Claude Sonnet 4.5", adapter: "anthropic", envKey: "ANTHROPIC_API_KEY",
    description: "Anthropic's balanced flagship — fast, strong coding and writing.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 3, outputPer1M: 15, currency: "USD" }
  },
  {
    id: "claude-haiku-4-5", provider: "anthropic", name: "Claude Haiku 4.5", adapter: "anthropic", envKey: "ANTHROPIC_API_KEY",
    description: "Fast, light Claude — quick answers with strong coding.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 1, outputPer1M: 5, currency: "USD" }
  },
  {
    id: "claude-3-7-sonnet-latest", provider: "anthropic", name: "Claude 3.7 Sonnet", adapter: "anthropic", envKey: "ANTHROPIC_API_KEY",
    description: "Claude with extended thinking.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 3, outputPer1M: 15, currency: "USD" }
  },
  {
    id: "claude-3-5-sonnet-latest", provider: "anthropic", name: "Claude 3.5 Sonnet", adapter: "anthropic", envKey: "ANTHROPIC_API_KEY",
    description: "Anthropic's balanced model — strong writing and reasoning.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 3, outputPer1M: 15, currency: "USD" }
  },
  {
    id: "claude-3-5-haiku-latest", provider: "anthropic", name: "Claude 3.5 Haiku", adapter: "anthropic", envKey: "ANTHROPIC_API_KEY",
    description: "Fast, light Claude model.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 0.8, outputPer1M: 4, currency: "USD" }
  },
  // ---- xAI ----
  {
    id: "grok-4", provider: "xai", name: "Grok 4", adapter: "openai", envKey: "XAI_API_KEY",
    baseUrl: "https://api.x.ai/v1",
    description: "xAI's flagship Grok 4 — deep reasoning with a no-filter tone.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 256000, pricing: { inputPer1M: 3, outputPer1M: 15, currency: "USD" }
  },
  {
    id: "grok-3", provider: "xai", name: "Grok 3", adapter: "openai", envKey: "XAI_API_KEY",
    baseUrl: "https://api.x.ai/v1",
    description: "xAI's Grok 3 — strong reasoning and live knowledge.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 3, outputPer1M: 15, currency: "USD" }
  },
  {
    id: "grok-2-latest", provider: "xai", name: "Grok 2", adapter: "openai", envKey: "XAI_API_KEY",
    baseUrl: "https://api.x.ai/v1",
    description: "xAI's Grok model with a no-filter personality.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 2, outputPer1M: 10, currency: "USD" }
  },
  // ---- DeepSeek ----
  {
    id: "deepseek-chat", provider: "deepseek", name: "DeepSeek V3", adapter: "openai", envKey: "DEEPSEEK_API_KEY",
    baseUrl: "https://api.deepseek.com/v1",
    description: "Open-weight chat model, strong at code.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 64000, pricing: { inputPer1M: 0.27, outputPer1M: 1.1, currency: "USD" }
  },
  {
    id: "deepseek-reasoner", provider: "deepseek", name: "DeepSeek R1", adapter: "openai", envKey: "DEEPSEEK_API_KEY",
    baseUrl: "https://api.deepseek.com/v1",
    description: "Reasoning model with visible chain-of-thought.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 64000, pricing: { inputPer1M: 0.55, outputPer1M: 2.19, currency: "USD" }
  },
  // ---- Mistral ----
  {
    id: "mistral-large-latest", provider: "mistral", name: "Mistral Large", adapter: "openai", envKey: "MISTRAL_API_KEY",
    baseUrl: "https://api.mistral.ai/v1",
    description: "Mistral's flagship model.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 2, outputPer1M: 6, currency: "USD" }
  },
  {
    id: "mistral-small-latest", provider: "mistral", name: "Mistral Small", adapter: "openai", envKey: "MISTRAL_API_KEY",
    baseUrl: "https://api.mistral.ai/v1",
    description: "Small, cheap and fast Mistral.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 0.1, outputPer1M: 0.3, currency: "USD" }
  },
  {
    id: "codestral-latest", provider: "mistral", name: "Codestral", adapter: "openai", envKey: "MISTRAL_API_KEY",
    baseUrl: "https://api.mistral.ai/v1",
    description: "Mistral's code-specialised model.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 256000, pricing: { inputPer1M: 0.3, outputPer1M: 0.9, currency: "USD" }
  },
  // ---- Meta / Llama via Together ----
  {
    id: "meta-llama/Llama-4-Maverick-17B-128E-Instruct-Turbo", provider: "meta", name: "Llama 4 Maverick", adapter: "openai", envKey: "TOGETHER_API_KEY",
    baseUrl: "https://api.together.xyz/v1",
    description: "Meta's Llama 4 Maverick — multimodal MoE with 1M context.",
    capabilities: ["chat", "vision", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.27, outputPer1M: 0.85, currency: "USD" }
  },
  {
    id: "meta-llama/Llama-4-Scout-17B-16E-Instruct", provider: "meta", name: "Llama 4 Scout", adapter: "openai", envKey: "TOGETHER_API_KEY",
    baseUrl: "https://api.together.xyz/v1",
    description: "Meta's lightweight Llama 4 Scout.",
    capabilities: ["chat", "vision", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 0.18, outputPer1M: 0.59, currency: "USD" }
  },
  {
    id: "meta-llama/Llama-3.3-70B-Instruct-Turbo", provider: "meta", name: "Llama 3.3 70B", adapter: "openai", envKey: "TOGETHER_API_KEY",
    baseUrl: "https://api.together.xyz/v1",
    description: "Meta's open-weight Llama 3.3.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 0.88, outputPer1M: 0.88, currency: "USD" }
  },
  // ---- Qwen via DashScope ----
  {
    id: "qwen3-coder-plus", provider: "qwen", name: "Qwen3 Coder Plus", adapter: "openai", envKey: "QWEN_API_KEY",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    description: "Alibaba's Qwen3 coding model with 1M context.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 1, outputPer1M: 5, currency: "USD" }
  },
  {
    id: "qwen-max", provider: "qwen", name: "Qwen Max", adapter: "openai", envKey: "QWEN_API_KEY",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    description: "Alibaba's strongest Qwen chat model.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 1.6, outputPer1M: 6.4, currency: "USD" }
  },
  {
    id: "qwen-plus", provider: "qwen", name: "Qwen Plus", adapter: "openai", envKey: "QWEN_API_KEY",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    description: "Alibaba's Qwen Plus chat model.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 0.4, outputPer1M: 1.2, currency: "USD" }
  },
  {
    id: "qwen-turbo", provider: "qwen", name: "Qwen Turbo", adapter: "openai", envKey: "QWEN_API_KEY",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    description: "Fast, cheap Qwen with 1M context.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 1000000, pricing: { inputPer1M: 0.05, outputPer1M: 0.2, currency: "USD" }
  },
  // ---- Cohere ----
  {
    id: "command-a", provider: "cohere", name: "Command A", adapter: "cohere", envKey: "COHERE_API_KEY",
    description: "Cohere's newest flagship — strong RAG and tool use.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 256000, pricing: { inputPer1M: 2.5, outputPer1M: 10, currency: "USD" }
  },
  {
    id: "command-r-plus", provider: "cohere", name: "Command R+", adapter: "cohere", envKey: "COHERE_API_KEY",
    description: "Cohere's RAG-optimized model.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 2.5, outputPer1M: 10, currency: "USD" }
  },
  // ---- Perplexity ----
  {
    id: "sonar-pro", provider: "perplexity", name: "Sonar Pro", adapter: "openai", envKey: "PERPLEXITY_API_KEY",
    baseUrl: "https://api.perplexity.ai",
    description: "Perplexity's search-grounded model with live web citations.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 200000, pricing: { inputPer1M: 3, outputPer1M: 15, currency: "USD" }
  },
  {
    id: "sonar", provider: "perplexity", name: "Sonar", adapter: "openai", envKey: "PERPLEXITY_API_KEY",
    baseUrl: "https://api.perplexity.ai",
    description: "Fast, cheap Perplexity model with live web search.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 1, outputPer1M: 1, currency: "USD" }
  },
  {
    id: "sonar-reasoning-pro", provider: "perplexity", name: "Sonar Reasoning Pro", adapter: "openai", envKey: "PERPLEXITY_API_KEY",
    baseUrl: "https://api.perplexity.ai",
    description: "Perplexity's reasoning model with live web search.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 128000, pricing: { inputPer1M: 2, outputPer1M: 8, currency: "USD" }
  },
  // ---- Groq ----
  {
    id: "openai/gpt-oss-120b", provider: "groq", name: "GPT-OSS 120B (Groq)", adapter: "openai", envKey: "GROQ_API_KEY",
    baseUrl: "https://api.groq.com/openai/v1",
    description: "Open-weight GPT-OSS 120B running on Groq's ultra-fast hardware.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 0.15, outputPer1M: 0.75, currency: "USD" }
  },
  {
    id: "llama-3.3-70b-versatile", provider: "groq", name: "Llama 3.3 70B (Groq)", adapter: "openai", envKey: "GROQ_API_KEY",
    baseUrl: "https://api.groq.com/openai/v1",
    description: "Llama 3.3 70B served at Groq speed.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072, pricing: { inputPer1M: 0.59, outputPer1M: 0.79, currency: "USD" }
  },
  {
    id: "llama-3.1-8b-instant", provider: "groq", name: "Llama 3.1 8B Instant", adapter: "openai", envKey: "GROQ_API_KEY",
    baseUrl: "https://api.groq.com/openai/v1",
    description: "Blazing-fast small Llama for quick tasks.",
    capabilities: ["chat", "tools", "streaming"],
    contextWindow: 131072, pricing: { inputPer1M: 0.05, outputPer1M: 0.08, currency: "USD" }
  },
  // ---- NVIDIA NIM (free endpoints, verified Dec 2026) ----
  {
    id: "nvidia/nemotron-3.5-lightning-30b-a3b", provider: "nvidia", name: "Nemotron 3.5 Lightning 30B", adapter: "openai", envKey: "NVIDIA_API_KEY",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    description: "Fast 30B-A3B MoE from NVIDIA for always-on agents and tool use.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 262144,
    freeTier: {
      basis: "NVIDIA NIM free endpoint (free NVIDIA Developer Program API key, no credit card)",
      limitations: "Prototyping/evaluation only, not production serving. Rate limits vary per model and are unpublished (community reports ~40 RPM, up to ~10,000 requests/day); prompts may be logged to improve NVIDIA products."
    }
  },
  {
    id: "nvidia/nemotron-3.5-bolt-e4b", provider: "nvidia", name: "Nemotron 3.5 Bolt E4B", adapter: "openai", envKey: "NVIDIA_API_KEY",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    description: "Compact Nemotron 3.5 vision-language model for coding, reasoning and tool use.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 65536,
    freeTier: {
      basis: "NVIDIA NIM free endpoint (free NVIDIA Developer Program API key, no credit card)",
      limitations: "Prototyping/evaluation only. Rate limits vary per model and are not published; prompts may be used to improve NVIDIA products."
    }
  },
  {
    id: "nvidia/nemotron-3-ultra-550b-a55b", provider: "nvidia", name: "Nemotron 3 Ultra 550B", adapter: "openai", envKey: "NVIDIA_API_KEY",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    description: "NVIDIA's 550B-a55b frontier MoE with 1M context for agentic reasoning and coding.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 1048576,
    freeTier: {
      basis: "NVIDIA NIM free endpoint (free NVIDIA Developer Program API key, no credit card)",
      limitations: "Prototyping/evaluation only. Rate limits vary per model and are unpublished; prompts may be used to improve NVIDIA products."
    }
  },
  {
    id: "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning", provider: "nvidia", name: "Nemotron 3 Nano Omni 30B", adapter: "openai", envKey: "NVIDIA_API_KEY",
    baseUrl: "https://integrate.api.nvidia.com/v1",
    description: "Omni-modal Nemotron reasoning over images, video, audio and text.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 262144,
    freeTier: {
      basis: "NVIDIA NIM free endpoint (free NVIDIA Developer Program API key, no credit card)",
      limitations: "Prototyping/evaluation only. Rate limits vary per model; prompts may be used to improve NVIDIA products."
    }
  },
  // ---- Hugging Face Inference Providers (free monthly credits) ----
  {
    id: "Qwen/Qwen3-Coder-30B-A3B-Instruct", provider: "huggingface", name: "Qwen3 Coder 30B (HF)", adapter: "openai", envKey: "HF_TOKEN",
    baseUrl: "https://router.huggingface.co/v1",
    description: "Open-weight Qwen3 coding MoE served through the Hugging Face router.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 262144,
    freeTier: {
      basis: "Hugging Face Inference Providers free monthly credits (HF_TOKEN from a free account)",
      limitations: "Free accounts get a small monthly credit allowance; once exhausted, requests fail or bill your HF account. Rate limits and routed providers vary."
    }
  },
  {
    id: "deepseek-ai/DeepSeek-R1-Distill-Qwen-32B", provider: "huggingface", name: "DeepSeek-R1 Distill 32B (HF)", adapter: "openai", envKey: "HF_TOKEN",
    baseUrl: "https://router.huggingface.co/v1",
    description: "Open-weight DeepSeek R1 reasoning distilled into Qwen 32B via the HF router.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 131072,
    freeTier: {
      basis: "Hugging Face Inference Providers free monthly credits (HF_TOKEN from a free account)",
      limitations: "Small monthly free credit allowance; no tool calling advertised for this endpoint."
    }
  },
  {
    id: "meta-llama/Llama-3.3-70B-Instruct", provider: "huggingface", name: "Llama 3.3 70B Instruct (HF)", adapter: "openai", envKey: "HF_TOKEN",
    baseUrl: "https://router.huggingface.co/v1",
    description: "Meta's open-weight Llama 3.3 70B through Hugging Face community inference.",
    capabilities: ["chat", "tools", "streaming", "long-context"],
    contextWindow: 131072,
    freeTier: {
      basis: "Hugging Face Inference Providers free monthly credits (HF_TOKEN from a free account)",
      limitations: "Monthly free credit allowance; routed providers may change; tool calling depends on the provider."
    }
  },
  {
    id: "microsoft/Phi-4", provider: "huggingface", name: "Phi-4 14B (HF)", adapter: "openai", envKey: "HF_TOKEN",
    baseUrl: "https://router.huggingface.co/v1",
    description: "Microsoft's open-weight Phi-4 14B reasoning model via Hugging Face.",
    capabilities: ["chat", "streaming", "long-context"],
    contextWindow: 16384,
    freeTier: {
      basis: "Hugging Face Inference Providers free monthly credits (HF_TOKEN from a free account)",
      limitations: "Monthly free credit allowance; no tool calling advertised for this endpoint."
    }
  }
];

/* ------------------------------------------------------------------ */
/* Ollama — local free models                                          */
/* ------------------------------------------------------------------ */

export interface OllamaCatalogEntry {
  /** Ollama tag, e.g. "qwen3.5:4b" */
  tag: string;
  name: string;
  family: string;
  license: string;
  /** Approximate download size in GB (weights only). */
  sizeGb: number;
  /** Minimum usable system RAM in GB (weights + KV cache + OS headroom). */
  minRamGb: number;
  /** Recommended comfortable RAM in GB. */
  recommendedRamGb: number;
  capabilities: Capability[];
  contextWindow: number;
  description: string;
}

/** Curated from ollama.com/library (checked Dec 2026). On-device tags only. */
export const OLLAMA_CATALOG: OllamaCatalogEntry[] = [
  { tag: "qwen3.5:4b", name: "Qwen3.5 4B", family: "Qwen", license: "Apache 2.0", sizeGb: 3.4, minRamGb: 6, recommendedRamGb: 12, capabilities: ["chat", "vision", "tools", "streaming", "long-context"], contextWindow: 262144, description: "Qwen3.5 multimodal small model — vision, tools and solid coding on 8 GB machines." },
  { tag: "qwen3.5:9b", name: "Qwen3.5 9B", family: "Qwen", license: "Apache 2.0", sizeGb: 6.6, minRamGb: 10, recommendedRamGb: 16, capabilities: ["chat", "vision", "tools", "streaming", "long-context"], contextWindow: 262144, description: "Big step up in reasoning and coding quality while still fitting a 16 GB GPU/PC." },
  { tag: "qwen3:8b", name: "Qwen3 8B", family: "Qwen", license: "Apache 2.0", sizeGb: 5.2, minRamGb: 8, recommendedRamGb: 16, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 40960, description: "Hybrid thinking/non-thinking Qwen3 model with tool calling." },
  { tag: "qwen2.5-coder:7b", name: "Qwen2.5 Coder 7B", family: "Qwen", license: "Apache 2.0", sizeGb: 4.7, minRamGb: 8, recommendedRamGb: 16, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 32768, description: "Code-specialised Qwen with fill-in-the-middle — strong for editing and small apps." },
  { tag: "qwen3-coder:30b", name: "Qwen3 Coder 30B-A3B", family: "Qwen", license: "Apache 2.0", sizeGb: 19, minRamGb: 24, recommendedRamGb: 32, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 262144, description: "Agentic coding MoE (3B active) — needs a 24 GB+ GPU or unified-memory box." },
  { tag: "deepseek-r1:8b", name: "DeepSeek-R1 8B", family: "DeepSeek", license: "MIT", sizeGb: 5.2, minRamGb: 8, recommendedRamGb: 16, capabilities: ["chat", "streaming", "long-context"], contextWindow: 131072, description: "Open-weight reasoning model — thinks step by step before answering." },
  { tag: "llama3.2:3b", name: "Llama 3.2 3B", family: "Meta", license: "Llama 3.2 Community", sizeGb: 2.0, minRamGb: 5, recommendedRamGb: 8, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 131072, description: "Tiny Meta model with tool calling — good for low-RAM laptops and quick tasks." },
  { tag: "llama3.1:8b", name: "Llama 3.1 8B", family: "Meta", license: "Llama 3.1 Community", sizeGb: 4.9, minRamGb: 8, recommendedRamGb: 16, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 131072, description: "General-purpose Meta assistant with tool calling and 128K context." },
  { tag: "gemma3:4b", name: "Gemma 3 4B", family: "Google", license: "Gemma Terms of Use", sizeGb: 3.3, minRamGb: 6, recommendedRamGb: 12, capabilities: ["chat", "vision", "streaming", "long-context"], contextWindow: 131072, description: "Google's small multimodal Gemma — reads images on a modest GPU." },
  { tag: "gemma3:12b", name: "Gemma 3 12B", family: "Google", license: "Gemma Terms of Use", sizeGb: 8.1, minRamGb: 12, recommendedRamGb: 24, capabilities: ["chat", "vision", "streaming", "long-context"], contextWindow: 131072, description: "Stronger multimodal Gemma for 16–24 GB GPUs." },
  { tag: "phi4:14b", name: "Phi-4 14B", family: "Microsoft", license: "MIT", sizeGb: 9.1, minRamGb: 12, recommendedRamGb: 20, capabilities: ["chat", "streaming", "long-context"], contextWindow: 16384, description: "Microsoft's reasoning-focused open model; light on tool calling." },
  { tag: "phi4-mini:3.8b", name: "Phi-4-mini 3.8B", family: "Microsoft", license: "MIT", sizeGb: 2.5, minRamGb: 6, recommendedRamGb: 8, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 131072, description: "Compact Microsoft model with function calling for small machines." },
  { tag: "mistral:7b", name: "Mistral 7B", family: "Mistral", license: "Apache 2.0", sizeGb: 4.1, minRamGb: 8, recommendedRamGb: 16, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 32768, description: "Apache-licensed Mistral with tool calling." },
  { tag: "nemotron-3-nano:4b", name: "Nemotron 3 Nano 4B", family: "NVIDIA", license: "NVIDIA Open Model License", sizeGb: 2.8, minRamGb: 6, recommendedRamGb: 12, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 131072, description: "Efficient NVIDIA agentic model with tool use and thinking mode." },
  { tag: "nemotron-3.5-lightning:30b", name: "Nemotron 3.5 Lightning 30B", family: "NVIDIA", license: "NVIDIA Open Model License", sizeGb: 19, minRamGb: 24, recommendedRamGb: 32, capabilities: ["chat", "tools", "streaming", "long-context"], contextWindow: 262144, description: "Always-on 30B-A3B agent model for 24 GB+ GPUs." }
];

/** Keep only safe Ollama tag characters (`family:size`). */
export function sanitizeOllamaTag(raw: string): string | null {
  const tag = String(raw ?? "").trim().toLowerCase();
  if (!tag || tag.length > 80) return null;
  if (!/^[a-z0-9][a-z0-9._-]*(?::[a-z0-9][a-z0-9._-]*)?$/.test(tag)) return null;
  return tag;
}

export function ollamaServerBaseUrl(): string {
  return (process.env.OLLAMA_BASE_URL || "http://127.0.0.1:11434").replace(/\/+$/, "");
}

/** True when the server itself can reach an Ollama daemon (local/self-hosted Nexus). */
export function isOllamaServerConfigured(): boolean {
  return Boolean(process.env.OLLAMA_BASE_URL && process.env.OLLAMA_BASE_URL.trim());
}

export function isOllamaModelId(id: string): boolean {
  return typeof id === "string" && id.startsWith("ollama:");
}

/** Synthetic ModelDef for any installed Ollama tag; known catalog tags carry their metadata. */
export function ollamaModelDef(rawTag: string): ModelDef | undefined {
  const tag = sanitizeOllamaTag(rawTag);
  if (!tag) return undefined;
  const meta = OLLAMA_CATALOG.find((e) => e.tag === tag);
  return {
    id: `ollama:${tag}`,
    provider: "ollama",
    name: meta ? `${meta.name} (Local)` : `${tag} (Local)`,
    description: meta
      ? meta.description
      : "Local Ollama model on your computer (capabilities not in the curated catalog).",
    capabilities: meta ? meta.capabilities : ["chat", "streaming"],
    contextWindow: meta?.contextWindow ?? 32768,
    adapter: "openai",
    envKey: "OLLAMA_BASE_URL",
    baseUrl: `${ollamaServerBaseUrl()}/v1`,
    apiModel: tag,
    local: true,
    ollamaTag: tag
  };
}

export function getModel(id: string): ModelDef | undefined {
  if (isOllamaModelId(id)) return ollamaModelDef(id.slice("ollama:".length));
  return MODELS.find((m) => m.id === id);
}

/** Quality ranking used when a model runs out of output budget or fails. */
const QUALITY_ORDER = [
  "claude-opus-4-1",
  "gpt-5",
  "claude-sonnet-4-5",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-2.5-pro",
  "o3",
  "grok-4",
  "gpt-4.1",
  "claude-haiku-4-5",
  "gpt-5-mini",
  "gemini-3.5-flash-lite",
  "nvidia/nemotron-3-ultra-550b-a55b",
  "gemini-2.5-flash",
  "gemini-3.1-flash-lite",
  "gpt-4o",
  "claude-3-7-sonnet-latest",
  "claude-3-5-sonnet-latest",
  "grok-3",
  "sonar-pro",
  "nvidia/nemotron-3.5-lightning-30b-a3b",
  "deepseek-reasoner",
  "gpt-4.1-mini",
  "gemini-1.5-pro",
  "mistral-large-latest",
  "Qwen/Qwen3-Coder-30B-A3B-Instruct",
  "deepseek-chat",
  "gpt-4o-mini",
  "claude-3-5-haiku-latest",
  "grok-2-latest",
  "o4-mini",
  "qwen3-coder-plus",
  "qwen-max",
  "openai/gpt-oss-120b",
  "nvidia/nemotron-3.5-bolt-e4b",
  "nvidia/nemotron-3-nano-omni-30b-a3b-reasoning",
  "qwen-plus",
  "command-a",
  "command-r-plus",
  "mistral-small-latest",
  "codestral-latest",
  "qwen-turbo",
  "sonar",
  "sonar-reasoning-pro",
  "llama-3.3-70b-versatile",
  "meta-llama/Llama-4-Maverick-17B-128E-Instruct-Turbo",
  "meta-llama/Llama-4-Scout-17B-16E-Instruct",
  "meta-llama/Llama-3.3-70B-Instruct-Turbo",
  "meta-llama/Llama-3.3-70B-Instruct",
  "deepseek-ai/DeepSeek-R1-Distill-Qwen-32B",
  "gemini-2.0-flash",
  "microsoft/Phi-4",
  "llama-3.1-8b-instant",
  "o1-mini",
  "nexus-free",
  "nexus-free-gptoss",
  "nexus-free-llama",
  "nexus-free-mistral",
  "nexus-free-fast"
];

const PROVIDER_LABELS: Record<string, string> = {
  free: "Nexus Free",
  openai: "OpenAI",
  google: "Google",
  anthropic: "Anthropic",
  xai: "xAI",
  deepseek: "DeepSeek",
  mistral: "Mistral",
  meta: "Meta",
  qwen: "Qwen",
  cohere: "Cohere",
  perplexity: "Perplexity",
  groq: "Groq",
  nvidia: "NVIDIA NIM",
  huggingface: "Hugging Face",
  ollama: "Ollama (Local)"
};

export function providerLabel(id: string): string {
  return PROVIDER_LABELS[id] ?? id;
}

export function providerConfigured(envKey: string): boolean {
  return Boolean(process.env[envKey] && process.env[envKey]!.trim().length > 0);
}

/** Nexus Free is on by default unless explicitly disabled. */
export function isFreeEnabled(): boolean {
  return process.env.NEXUS_FREE_DISABLED !== "1" && process.env.NEXUS_FREE_DISABLED !== "true";
}

/** True when a model is served through the keyless Nexus free relay (no direct provider key). */
export function isRelayed(m: ModelDef): boolean {
  if (m.provider === "free" || m.provider === "ollama") return false;
  return !providerConfigured(m.envKey) && isFreeEnabled();
}

export function isProviderAvailable(providerId: ProviderId): boolean {
  if (providerId === "free") return isFreeEnabled();
  if (providerId === "ollama") return true; // local runtime availability is checked by /api/ollama
  const provider = PROVIDERS.find((p) => p.id === providerId);
  if (!provider) return false;
  // Direct key present, or the free relay covers it while enabled.
  return providerConfigured(provider.envKey) || isFreeEnabled();
}

export function ollamaAvailableOnServer(m: ModelDef): boolean {
  return Boolean(m.local && isOllamaServerConfigured());
}

export function isModelAvailable(m: ModelDef): boolean {
  if (m.provider === "ollama" || m.local) return ollamaAvailableOnServer(m);
  return isProviderAvailable(m.provider);
}

/**
 * What "free" honestly means for this model under the currently configured
 * access method. Nothing is labelled free unless it can be used without
 * payment right now.
 */
export function freeAccessFor(m: ModelDef): FreeAccessInfo {
  if (m.provider === "ollama" || m.local) {
    return {
      badge: "free-local",
      label: "FREE LOCAL",
      basis: "Runs on your own computer through Ollama — no external inference charges.",
      limitations: "Requires Ollama and the downloaded model (several GB). Speed, context and quality depend on your RAM/VRAM.",
      local: true,
      blockedInFreeMode: false
    };
  }
  if (m.provider === "free") {
    return {
      badge: "free",
      label: "FREE",
      basis: "Keyless Nexus Free relay — no API key, no provider payment.",
      limitations: isFreeEnabled()
        ? "Shared keyless capacity can queue or throttle at busy times; some relay endpoints hold roughly one reply per 45 seconds. Quality varies by routed model."
        : "Nexus Free is disabled on this server (NEXUS_FREE_DISABLED).",
      local: false,
      blockedInFreeMode: false
    };
  }
  if (providerConfigured(m.envKey)) {
    if (m.freeTier) {
      return {
        badge: "free-limited",
        label: "FREE LIMITED",
        basis: m.freeTier.basis,
        limitations: m.freeTier.limitations,
        local: false,
        blockedInFreeMode: false
      };
    }
    return {
      badge: "paid",
      label: "PAID",
      basis: `Direct ${providerLabel(m.provider)} API key is configured — requests bill per token.`,
      limitations: "Uses paid API credits from your provider account. FREE MODE blocks this model.",
      local: false,
      blockedInFreeMode: true
    };
  }
  if (isRelayed(m)) {
    return {
      badge: "free-limited",
      label: "FREE LIMITED",
      basis: `No ${providerLabel(m.provider)} key configured — served through the keyless Nexus free relay at no charge.`,
      limitations: "Shared keyless gateways with rate limits and variable availability. Add a direct provider key for full, unthrottled access.",
      local: false,
      blockedInFreeMode: false
    };
  }
  return {
    badge: "paid",
    label: "PAID",
    basis: `${providerLabel(m.provider)} API key is not configured.`,
    limitations: "Requires a paid provider key configured on the server; unavailable until then.",
    local: false,
    blockedInFreeMode: true
  };
}

/** FREE MODE refuses anything that can spend money (paid keys and trial credits). */
export function isBlockedInFreeMode(m: ModelDef): boolean {
  const access = freeAccessFor(m);
  if (access.badge === "paid") return true;
  if (m.freeTier?.trial) return true;
  return false;
}

const rankIndex = (id: string) => {
  const i = QUALITY_ORDER.indexOf(id);
  return i === -1 ? QUALITY_ORDER.length : i;
};

/**
 * Available models ranked best-first, excluding the current one.
 * `freeOnly` keeps fallbacks inside genuinely free access so a free request
 * never silently lands on a paid key.
 */
export function fallbackModels(currentId: string, opts?: { freeOnly?: boolean }): ModelDef[] {
  const current = getModel(currentId);
  const mustBeFree = Boolean(opts?.freeOnly) || (current ? !isBlockedInFreeMode(current) && freeAccessFor(current).badge !== "paid" : false);
  return MODELS
    .filter((m) => m.id !== currentId && isModelAvailable(m) && m.provider !== "ollama")
    .filter((m) => (mustBeFree ? !isBlockedInFreeMode(m) : true))
    .sort((a, b) => rankIndex(a.id) - rankIndex(b.id));
}

/** Public view of a model, with honest free-access metadata. */
export function publicModelView(m: ModelDef) {
  return {
    id: m.id,
    provider: m.provider,
    name: m.name,
    description: m.description,
    capabilities: m.capabilities,
    contextWindow: m.contextWindow ?? null,
    pricing: m.pricing ?? null,
    available: m.provider === "ollama" ? true : isModelAvailable(m),
    relay: isRelayed(m),
    local: Boolean(m.local),
    free: freeAccessFor(m)
  };
}

/**
 * Safe public view of the registry (no env keys, no secrets).
 * `ollamaTags` are installed local model tags reported by the desktop bridge
 * or discovered on the server's local Ollama daemon.
 */
export function publicModelList(ollamaTags: string[] = []) {
  const base = MODELS.map(publicModelView);
  const seen = new Set(base.map((m) => m.id));
  for (const raw of ollamaTags) {
    const def = ollamaModelDef(raw);
    if (!def || seen.has(def.id)) continue;
    seen.add(def.id);
    base.push({ ...publicModelView(def), available: true });
  }
  return base;
}
