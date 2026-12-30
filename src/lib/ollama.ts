/** Shared (client + server safe) Ollama types and helpers. */

export interface OllamaModelInfo {
  /** Exact Ollama model name including tag, e.g. "qwen3.5:4b". */
  name: string;
  sizeBytes: number;
  modifiedAt?: string;
  family?: string;
  parameters?: string;
  quantization?: string;
}

export interface OllamaHardware {
  totalMemGb: number;
  freeMemGb: number;
  cpus: number;
  cpuModel?: string;
  platform: string;
  gpus?: { name: string; vramGb?: number | null }[];
}

export interface OllamaStatusInfo {
  reachable: boolean;
  version?: string;
  baseUrl?: string;
  error?: string;
  models: OllamaModelInfo[];
  hardware?: OllamaHardware;
  /** Where the answer came from: the Electron main process or the server host. */
  source?: "desktop" | "server";
}

export interface OllamaPullProgress {
  status: string;
  digest?: string;
  total?: number;
  completed?: number;
  percent?: number;
  done?: boolean;
  error?: string;
}

/** Parse one NDJSON progress line from Ollama's /api/pull. */
export function parseOllamaPullLine(line: string): OllamaPullProgress | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  try {
    const obj = JSON.parse(trimmed) as Record<string, unknown>;
    const total = typeof obj.total === "number" ? obj.total : undefined;
    const completed = typeof obj.completed === "number" ? obj.completed : undefined;
    const status = typeof obj.status === "string" ? obj.status : "";
    if (obj.error) return { status, error: String(obj.error), done: true };
    const percent = total && completed !== undefined ? Math.max(0, Math.min(100, (completed / total) * 100)) : undefined;
    return {
      status,
      digest: typeof obj.digest === "string" ? obj.digest : undefined,
      total,
      completed,
      percent,
      done: status === "success"
    };
  } catch {
    return null;
  }
}

/** Normalize whatever /api/tags returns into our model list shape. */
export function normalizeOllamaModels(raw: unknown): OllamaModelInfo[] {
  const list = Array.isArray(raw) ? raw : [];
  const out: OllamaModelInfo[] = [];
  for (const item of list.slice(0, 500)) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const name = typeof o.name === "string" ? o.name : typeof o.model === "string" ? o.model : "";
    if (!name) continue;
    const details = (o.details && typeof o.details === "object" ? o.details : {}) as Record<string, unknown>;
    out.push({
      name,
      sizeBytes: typeof o.size === "number" ? o.size : 0,
      modifiedAt: typeof o.modified_at === "string" ? o.modified_at : undefined,
      family: typeof details.family === "string" ? details.family : undefined,
      parameters: typeof details.parameter_size === "string" ? details.parameter_size : undefined,
      quantization: typeof details.quantization_level === "string" ? details.quantization_level : undefined
    });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

export function formatBytes(n: number | undefined | null): string {
  if (!n || n <= 0) return "—";
  const gb = n / 1024 ** 3;
  if (gb >= 1) return `${gb.toFixed(1)} GB`;
  return `${Math.max(1, Math.round(n / 1024 ** 2))} MB`;
}
