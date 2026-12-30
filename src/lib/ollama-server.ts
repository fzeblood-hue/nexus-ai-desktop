import os from "node:os";
import { ollamaServerBaseUrl } from "@/lib/providers/registry";
import {
  normalizeOllamaModels,
  type OllamaHardware,
  type OllamaStatusInfo
} from "@/lib/ollama";

export function serverHardware(): OllamaHardware {
  const cpus = os.cpus();
  return {
    totalMemGb: Math.round((os.totalmem() / 1024 ** 3) * 10) / 10,
    freeMemGb: Math.round((os.freemem() / 1024 ** 3) * 10) / 10,
    cpus: cpus.length,
    cpuModel: cpus[0]?.model?.trim(),
    platform: process.platform
  };
}

async function ollamaFetch(path: string, init?: RequestInit, timeoutMs = 3500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(`${ollamaServerBaseUrl()}${path}`, {
      ...init,
      signal: controller.signal,
      cache: "no-store"
    });
  } finally {
    clearTimeout(timer);
  }
}

export async function getServerOllamaStatus(): Promise<OllamaStatusInfo> {
  const baseUrl = ollamaServerBaseUrl();
  try {
    const versionRes = await ollamaFetch("/api/version");
    if (!versionRes.ok) {
      return { reachable: false, baseUrl, models: [], error: `Ollama responded HTTP ${versionRes.status}`, hardware: serverHardware(), source: "server" };
    }
    const versionJson = (await versionRes.json().catch(() => ({}))) as Record<string, unknown>;
    let models: OllamaStatusInfo["models"] = [];
    try {
      const tagsRes = await ollamaFetch("/api/tags");
      if (tagsRes.ok) {
        const tagsJson = (await tagsRes.json()) as Record<string, unknown>;
        models = normalizeOllamaModels(tagsJson.models);
      }
    } catch {
      // version worked, tags failed — report reachable with no models
    }
    return {
      reachable: true,
      version: typeof versionJson.version === "string" ? versionJson.version : undefined,
      baseUrl,
      models,
      hardware: serverHardware(),
      source: "server"
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const hint = /abort/i.test(msg) ? "timed out" : msg;
    return {
      reachable: false,
      baseUrl,
      models: [],
      error: `Ollama is not reachable at ${baseUrl} (${hint}). Install Ollama and make sure it is running.`,
      hardware: serverHardware(),
      source: "server"
    };
  }
}

/** Proxy a model pull from the server host's Ollama; returns the upstream NDJSON stream. */
export async function pullServerOllama(tag: string, signal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return fetch(`${ollamaServerBaseUrl()}/api/pull`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: tag, stream: true }),
    signal: controller.signal,
    cache: "no-store"
  });
}

export async function deleteServerOllama(tag: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await ollamaFetch("/api/delete", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: tag })
    }, 15000);
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      return { ok: false, error: text.slice(0, 300) || `Ollama HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
