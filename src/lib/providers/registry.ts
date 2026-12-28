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
  | "free";

export type Capability =
  | "chat"
  | "vision"
  | "tools"
  | "streaming"
  | "long-context";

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
  { id: "groq", name: "Groq", envKey: "GROQ_API_KEY", docsUrl: "https://console.groq.com/docs", description: "Ultra-fast Llama and GPT-OSS inference." }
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
    id: "gemini-2.5-pro", provider: "google", name: "Gemini 2.5 Pro", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Google's flagship thinking model — 1M context, strong coding.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 1.25, outputPer1M: 10, currency: "USD" }
  },
  {
    id: "gemini-2.5-flash", provider: "google", name: "Gemini 2.5 Flash", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Fast, cheap Gemini with thinking and multimodal input.",
    capabilities: ["chat", "vision", "tools", "streaming", "long-context"],
    contextWindow: 1048576, pricing: { inputPer1M: 0.3, outputPer1M: 2.5, currency: "USD" }
  },
  {
    id: "gemini-2.0-flash", provider: "google", name: "Gemini 2.0 Flash", adapter: "google", envKey: "GOOGLE_API_KEY",
    description: "Fast multimodal Gemini with a huge context window.",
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
  }
];

export function getModel(id: string): ModelDef | undefined {
  return MODELS.find((m) => m.id === id);
}

/** Quality ranking used when a model runs out of output budget or fails. */
const QUALITY_ORDER = [
  "claude-opus-4-1",
  "gpt-5",
  "claude-sonnet-4-5",
  "gemini-2.5-pro",
  "o3",
  "grok-4",
  "gpt-4.1",
  "claude-haiku-4-5",
  "gpt-5-mini",
  "gemini-2.5-flash",
  "gpt-4o",
  "claude-3-7-sonnet-latest",
  "claude-3-5-sonnet-latest",
  "grok-3",
  "sonar-pro",
  "deepseek-reasoner",
  "gpt-4.1-mini",
  "gemini-1.5-pro",
  "mistral-large-latest",
  "deepseek-chat",
  "gpt-4o-mini",
  "claude-3-5-haiku-latest",
  "grok-2-latest",
  "o4-mini",
  "qwen3-coder-plus",
  "qwen-max",
  "openai/gpt-oss-120b",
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
  "gemini-2.0-flash",
  "llama-3.1-8b-instant",
  "o1-mini",
  "nexus-free",
  "nexus-free-gptoss",
  "nexus-free-llama",
  "nexus-free-mistral",
  "nexus-free-fast"
];

/** Available models ranked best-first, excluding the current one. */
export function fallbackModels(currentId: string): ModelDef[] {
  const rank = (id: string) => {
    const i = QUALITY_ORDER.indexOf(id);
    return i === -1 ? QUALITY_ORDER.length : i;
  };
  return MODELS
    .filter((m) => m.id !== currentId && isModelAvailable(m))
    .sort((a, b) => rank(a.id) - rank(b.id));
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
  if (m.provider === "free") return false;
  return !providerConfigured(m.envKey) && isFreeEnabled();
}

export function isProviderAvailable(providerId: ProviderId): boolean {
  if (providerId === "free") return isFreeEnabled();
  const provider = PROVIDERS.find((p) => p.id === providerId);
  if (!provider) return false;
  // Direct key present, or the free relay covers it while enabled.
  return providerConfigured(provider.envKey) || isFreeEnabled();
}

export function isModelAvailable(m: ModelDef): boolean {
  return isProviderAvailable(m.provider);
}

/** Safe public view of the registry (no env keys, no secrets). */
export function publicModelList() {
  return MODELS.map((m) => ({
    id: m.id,
    provider: m.provider,
    name: m.name,
    description: m.description,
    capabilities: m.capabilities,
    contextWindow: m.contextWindow ?? null,
    pricing: m.pricing ?? null,
    available: isModelAvailable(m),
    relay: isRelayed(m)
  }));
}
