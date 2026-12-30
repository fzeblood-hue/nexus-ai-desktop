"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Check,
  Cpu,
  Download,
  Eye,
  Gift,
  HardDrive,
  MessageSquare,
  RefreshCw,
  Search,
  Shield,
  Sparkles,
  Star,
  Trash2,
  Wrench,
  Zap
} from "lucide-react";
import { apiFetch } from "@/lib/client-api";
import type { PreferencesRow, PublicModel } from "@/lib/types";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";
import { freeBadgeClass, providerName } from "@/components/chat/model-picker";
import {
  PROBE_SYSTEM_PROMPT,
  PROBE_USER_PROMPT,
  parseToolProbe,
  type CapabilityReport
} from "@/lib/capabilities";
import {
  formatBytes,
  parseOllamaPullLine,
  type OllamaPullProgress,
  type OllamaStatusInfo
} from "@/lib/ollama";
import type { OllamaCatalogEntry } from "@/lib/providers/registry";

const FREE_ORDER: { badge: string; label: string; description: string }[] = [
  { badge: "free", label: "GREEN — FREE", description: "No provider payment required for the currently configured access method." },
  { badge: "free-local", label: "BLUE — FREE LOCAL", description: "Runs on your own computer — no external inference charges." },
  { badge: "free-limited", label: "YELLOW — FREE LIMITED", description: "Free usage allowance or rate limits apply." },
  { badge: "free-trial", label: "PURPLE — FREE TRIAL", description: "Temporary promotional credits. FREE MODE blocks these." },
  { badge: "paid", label: "GRAY — PAID", description: "Requires paid access. Optional, and blocked when FREE MODE is on." }
];

const STATUS_CHIP: Record<string, string> = {
  ready: "border-emerald-500/50 bg-emerald-500/15 text-emerald-300",
  limited: "border-amber-500/50 bg-amber-500/15 text-amber-200",
  none: "border-ink-600 bg-ink-800 text-muted",
  untested: "border-ink-600 bg-ink-800 text-muted",
  unsupported: "border-red-500/50 bg-red-500/15 text-red-300"
};

const STATUS_RANK: Record<string, number> = { ready: 0, limited: 1, untested: 2, none: 3, unsupported: 4 };

function formatContext(n: number | null): string {
  if (!n) return "—";
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M tokens`;
  return `${Math.round(n / 1000)}K tokens`;
}

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "Never";
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "Never";
  const diff = Date.now() - t;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return new Date(t).toLocaleDateString();
}

function modelCapabilityChips(report: CapabilityReport | undefined, model: PublicModel): { label: string; on: boolean }[] {
  const f = report?.flags;
  const declared = model.capabilities ?? [];
  return [
    { label: "Text", on: f ? f.text : declared.includes("chat") },
    { label: "Vision", on: f ? f.vision : declared.includes("vision") },
    { label: "Files", on: f ? f.fileAnalysis : declared.includes("long-context") && declared.includes("tools") },
    { label: "Tools", on: f ? f.toolCalling : declared.includes("tools") },
    { label: "PowerShell", on: Boolean(f?.powershell) },
    { label: "Apps", on: Boolean(f?.appLaunch) },
    { label: "Computer", on: Boolean(f?.computerInteraction) },
    { label: "Multi-step", on: Boolean(f?.autonomousMultiStep) }
  ];
}

function OllamaStatusChip({ status }: { status: string }) {
  return (
    <span className={cn("rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide", STATUS_CHIP[status] ?? STATUS_CHIP.untested)}>
      {STATUS_META_LABEL[status] ?? status}
    </span>
  );
}

const STATUS_META_LABEL: Record<string, string> = {
  ready: "GREEN — READY",
  limited: "YELLOW — LIMITED",
  none: "GRAY — NO CONTROL",
  untested: "GRAY — UNTESTED",
  unsupported: "RED — UNSUPPORTED"
};

function desktopExecutionTest(): Promise<{ verified: boolean; detail: string }> {
  return (async () => {
    const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
    if (!bridge?.invoke) {
      return { verified: false, detail: "Desktop bridge not connected — execution through Nexus could not be verified." };
    }
    try {
      const sys = await bridge.invoke("system_info", {});
      const ps = await bridge.invoke("run_command", { command: "Write-Output NEXUS_CAP_OK" });
      const sysOk = sys && sys.ok === true;
      const psOk = ps && ps.ok === true && typeof ps.stdout === "string" && ps.stdout.includes("NEXUS_CAP_OK");
      if (sysOk && psOk) {
        return { verified: true, detail: "Desktop bridge executed system_info and PowerShell Write-Output NEXUS_CAP_OK." };
      }
      return {
        verified: false,
        detail: `Desktop execution check failed (system_info ${sysOk ? "ok" : "failed"}, PowerShell ${psOk ? "ok" : "failed"}).`
      };
    } catch (err) {
      return { verified: false, detail: `Desktop execution failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  })();
}

function localOllamaProbe(tag: string): Promise<{ text: string; gotText: boolean; error: string | null }> {
  return new Promise((resolve) => {
    const bridge = typeof window !== "undefined" ? window.nexusDesktop : undefined;
    const api = bridge?.ollama;
    if (!api) {
      resolve({ text: "", gotText: false, error: "The Ollama desktop bridge is not available (open the desktop app to test local models)." });
      return;
    }
    const streamId = `cap-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    let text = "";
    let settled = false;
    let unsubscribe: (() => void) | null = null;
    const finish = (error: string | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        unsubscribe?.();
      } catch {
        // ignore
      }
      resolve({ text, gotText: text.trim().length > 0, error });
    };
    const timer = setTimeout(() => {
      void api.abortChat(streamId);
      finish("Local model probe timed out after 90 seconds.");
    }, 90000);
    unsubscribe = api.onChat((evt) => {
      if (evt.streamId !== streamId) return;
      if (evt.type === "delta" && evt.text) text += evt.text;
      else if (evt.type === "done") finish(null);
      else if (evt.type === "error") finish(evt.message || "Local model returned an error.");
    });
    void api
      .startChat({
        streamId,
        tag,
        system: PROBE_SYSTEM_PROMPT,
        messages: [{ role: "user", content: PROBE_USER_PROMPT }],
        maxTokens: 400,
        temperature: 0
      })
      .then((res) => {
        if (!res.ok) finish(res.error || "Could not start the local model probe.");
      })
      .catch((err) => finish(err instanceof Error ? err.message : String(err)));
  });
}

export default function ModelsPage() {
  const [models, setModels] = useState<PublicModel[]>([]);
  const [reports, setReports] = useState<Record<string, CapabilityReport>>({});
  const [prefs, setPrefs] = useState<PreferencesRow | null>(null);
  const [ollama, setOllama] = useState<OllamaStatusInfo | null>(null);
  const [catalog, setCatalog] = useState<OllamaCatalogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testing, setTesting] = useState<Record<string, boolean>>({});
  const [testErrors, setTestErrors] = useState<Record<string, string>>({});
  const [pullState, setPullState] = useState<Record<string, OllamaPullProgress>>({});
  const [ollamaBusy, setOllamaBusy] = useState<string | null>(null);
  const [ollamaMsg, setOllamaMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const autoRetestStarted = useRef(false);
  const desktopAvailable = typeof window !== "undefined" && Boolean(window.nexusDesktop?.isDesktop);
  const bridgeOllama = typeof window !== "undefined" ? window.nexusDesktop?.ollama : undefined;

  const loadModelsWithTags = useCallback(async (tags: string[]) => {
    const qs = tags.length ? `?ollama=${encodeURIComponent(tags.join(","))}` : "";
    const res = await apiFetch<{ models: PublicModel[] }>(`/api/models${qs}`);
    setModels(res.models);
  }, []);

  const refreshOllama = useCallback(async (): Promise<OllamaStatusInfo | null> => {
    try {
      if (bridgeOllama) {
        const st = await bridgeOllama.status();
        const next: OllamaStatusInfo = {
          reachable: Boolean(st.reachable),
          version: st.version,
          baseUrl: st.baseUrl,
          error: st.error,
          models: st.models ?? [],
          hardware: st.hardware as OllamaStatusInfo["hardware"],
          source: "desktop"
        };
        setOllama(next);
        await loadModelsWithTags(next.models.map((m) => m.name));
        return next;
      }
      const res = await apiFetch<{ status: OllamaStatusInfo; catalog: OllamaCatalogEntry[] }>("/api/ollama");
      setOllama(res.status);
      if (Array.isArray(res.catalog)) setCatalog(res.catalog);
      await loadModelsWithTags(res.status.models.map((m) => m.name));
      return res.status;
    } catch (err) {
      setOllama({
        reachable: false,
        models: [],
        error: err instanceof Error ? err.message : "Could not check Ollama status."
      });
      return null;
    }
  }, [bridgeOllama, loadModelsWithTags]);

  const loadCapabilities = useCallback(async () => {
    try {
      const res = await apiFetch<{ reports: CapabilityReport[] }>("/api/capabilities");
      const map: Record<string, CapabilityReport> = {};
      for (const r of res.reports ?? []) map[r.modelId] = r;
      setReports(map);
    } catch {
      // capability cache requires auth; page is authed so only transient errors land here
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const [prefsRes] = await Promise.all([
          apiFetch<{ preferences: PreferencesRow }>("/api/preferences"),
          loadCapabilities()
        ]);
        setPrefs(prefsRes.preferences);
        // Catalog is always available from the server route (even in the desktop app).
        try {
          const meta = await apiFetch<{ status: OllamaStatusInfo; catalog: OllamaCatalogEntry[] }>("/api/ollama");
          if (Array.isArray(meta.catalog)) setCatalog(meta.catalog);
        } catch {
          // catalog fetch failure is non-fatal
        }
        await refreshOllama();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load models.");
      } finally {
        setLoading(false);
      }
    })();
  }, [loadCapabilities, refreshOllama]);

  // Stream pull progress from the desktop Ollama bridge.
  useEffect(() => {
    if (!bridgeOllama?.onProgress) return;
    const off = bridgeOllama.onProgress((p) => {
      setPullState((prev) => ({ ...prev, [p.tag]: { ...p, status: p.status ?? "downloading" } }));
      if (p.done) {
        if (!p.error) {
          setOllamaMsg({ kind: "ok", text: `${p.tag} downloaded and ready to chat.` });
          void refreshOllama();
        } else if (p.status === "error") {
          setOllamaMsg({ kind: "err", text: `Download failed for ${p.tag}: ${p.error}` });
        }
      }
    });
    return off;
  }, [bridgeOllama, refreshOllama]);

  const runCapabilityTest = useCallback(
    async (model: PublicModel) => {
      setTesting((prev) => ({ ...prev, [model.id]: true }));
      setTestErrors((prev) => {
        const next = { ...prev };
        delete next[model.id];
        return next;
      });
      const applyReport = (report: CapabilityReport) => {
        setReports((prev) => ({ ...prev, [report.modelId]: report }));
      };
      try {
        const isLocal = model.local === true || model.provider === "ollama";
        if (isLocal) {
          if (ollama?.source === "server" && ollama.reachable) {
            const res = await apiFetch<{ report: CapabilityReport }>("/api/capabilities", {
              method: "POST",
              body: JSON.stringify({ action: "verify", modelId: model.id })
            });
            applyReport(res.report);
            return;
          }
          const tag = model.id.replace(/^ollama:/, "");
          const probe = await localOllamaProbe(tag);
          if (probe.error && !probe.gotText) {
            const res = await apiFetch<{ report: CapabilityReport }>("/api/capabilities", {
              method: "POST",
              body: JSON.stringify({
                action: "client_verify",
                modelId: model.id,
                clientProbe: { gotText: false, toolProtocolVerified: false, probeFailed: true, detail: probe.error },
                desktop: { verified: false, detail: "Desktop execution test not run." }
              })
            });
            applyReport(res.report);
            return;
          }
          const parsed = parseToolProbe(probe.text);
          const desktop = parsed.ok ? await desktopExecutionTest() : { verified: false, detail: "Tool-call probe failed — desktop execution not attempted." };
          const res = await apiFetch<{ report: CapabilityReport }>("/api/capabilities", {
            method: "POST",
            body: JSON.stringify({
              action: "client_verify",
              modelId: model.id,
              clientProbe: {
                gotText: probe.gotText,
                toolProtocolVerified: parsed.ok,
                probeFailed: false,
                detail: parsed.ok ? "Valid nexus-tool call with correct arguments." : parsed.reason
              },
              desktop
            })
          });
          applyReport(res.report);
          return;
        }

        const res = await apiFetch<{ report: CapabilityReport }>("/api/capabilities", {
          method: "POST",
          body: JSON.stringify({ action: "verify", modelId: model.id })
        });
        let report = res.report;
        applyReport(report);
        if (report.toolProtocolVerified && !report.desktopVerified && window.nexusDesktop?.invoke) {
          const desktop = await desktopExecutionTest();
          const reported = await apiFetch<{ report: CapabilityReport }>("/api/capabilities", {
            method: "POST",
            body: JSON.stringify({ action: "report", modelId: model.id, desktop })
          });
          report = reported.report;
          applyReport(report);
        }
      } catch (err) {
        setTestErrors((prev) => ({ ...prev, [model.id]: err instanceof Error ? err.message : String(err) }));
      } finally {
        setTesting((prev) => ({ ...prev, [model.id]: false }));
      }
    },
    [ollama]
  );

  // Refresh capability results whose cached config hash is stale (model/provider
  // configuration changed since the last test).
  useEffect(() => {
    if (loading || autoRetestStarted.current) return;
    autoRetestStarted.current = true;
    const stale = models
      .filter((m) => reports[m.id]?.stale && m.available)
      .filter((m) => !(m.provider === "ollama") || Boolean(bridgeOllama) || (ollama?.source === "server" && ollama.reachable))
      .slice(0, 6);
    if (stale.length === 0) return;
    (async () => {
      for (const m of stale) await runCapabilityTest(m);
    })();
  }, [loading, models, reports, bridgeOllama, ollama, runCapabilityTest]);

  const setDefault = async (modelId: string) => {
    setBusyId(modelId);
    try {
      const res = await apiFetch<{ preferences: PreferencesRow }>("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ default_model_id: modelId })
      });
      setPrefs(res.preferences);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set default model.");
    } finally {
      setBusyId(null);
    }
  };

  const pullModel = async (entry: OllamaCatalogEntry) => {
    if (typeof window !== "undefined") {
      const ok = window.confirm(
        `Download ${entry.name} (${entry.tag})?\n\nSize: ~${entry.sizeGb} GB\nRequires at least ${entry.minRamGb} GB RAM (recommended ${entry.recommendedRamGb} GB).\n\nNexus only downloads models when you click — nothing is downloaded automatically.`
      );
      if (!ok) return;
    }
    setOllamaMsg(null);
    if (bridgeOllama) {
      setPullState((prev) => ({ ...prev, [entry.tag]: { tag: entry.tag, status: "starting", percent: 0 } }));
      const res = await bridgeOllama.pull(entry.tag);
      if (!res.ok) {
        setOllamaMsg({ kind: "err", text: res.error || "Could not start the download." });
        setPullState((prev) => ({ ...prev, [entry.tag]: { tag: entry.tag, status: "error", done: true, error: res.error } }));
      }
      return;
    }
    if (ollama?.source === "server" && ollama.reachable) {
      try {
        setOllamaBusy(entry.tag);
        const res = await fetch("/api/ollama", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "pull", tag: entry.tag })
        });
        if (!res.ok || !res.body) {
          const body = await res.json().catch(() => ({}));
          throw new Error((body as { error?: string }).error || `Pull failed (${res.status})`);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buffer.indexOf("\n")) !== -1) {
            const line = buffer.slice(0, idx);
            buffer = buffer.slice(idx + 1);
            const parsed = parseOllamaPullLine(line);
            if (!parsed) continue;
            setPullState((prev) => ({ ...prev, [entry.tag]: parsed }));
          }
        }
        setOllamaMsg({ kind: "ok", text: `${entry.name} downloaded.` });
        await refreshOllama();
      } catch (err) {
        setOllamaMsg({ kind: "err", text: err instanceof Error ? err.message : "Download failed." });
      } finally {
        setOllamaBusy(null);
      }
      return;
    }
    setOllamaMsg({ kind: "err", text: "Connect Ollama in the Nexus desktop app to download local models." });
  };

  const cancelPull = async (tag: string) => {
    if (bridgeOllama) await bridgeOllama.cancelPull(tag);
  };

  const removeModel = async (tag: string) => {
    if (typeof window !== "undefined" && !window.confirm(`Remove local model ${tag} from this computer? You can download it again later.`)) return;
    setOllamaBusy(`remove:${tag}`);
    setOllamaMsg(null);
    try {
      if (bridgeOllama) {
        const res = await bridgeOllama.remove(tag);
        if (!res.ok) throw new Error(res.error || "Remove failed.");
      } else {
        await apiFetch("/api/ollama", { method: "POST", body: JSON.stringify({ action: "delete", tag }) });
      }
      setOllamaMsg({ kind: "ok", text: `Removed ${tag}.` });
      await refreshOllama();
    } catch (err) {
      setOllamaMsg({ kind: "err", text: err instanceof Error ? err.message : "Remove failed." });
    } finally {
      setOllamaBusy(null);
    }
  };

  const installOllama = async () => {
    if (!bridgeOllama) return;
    setOllamaBusy("install");
    setOllamaMsg(null);
    try {
      const res = await bridgeOllama.install();
      if (res.ok) {
        setOllamaMsg({ kind: "ok", text: res.alreadyInstalled ? "Ollama is already installed. Start the Ollama app, then refresh." : "Ollama installed. Start it from the Start Menu, then refresh." });
        await refreshOllama();
      } else {
        setOllamaMsg({ kind: "err", text: res.error || "Ollama install failed." });
      }
    } catch (err) {
      setOllamaMsg({ kind: "err", text: err instanceof Error ? err.message : "Ollama install failed." });
    } finally {
      setOllamaBusy(null);
    }
  };

  const q = query.trim().toLowerCase();
  const filteredModels = useMemo(
    () =>
      models.filter((m) => {
        if (!q) return true;
        return `${m.name} ${m.id} ${providerName(m.provider)} ${m.description ?? ""} ${m.free?.label ?? ""}`.toLowerCase().includes(q);
      }),
    [models, q]
  );

  const freeModels = useMemo(
    () => filteredModels.filter((m) => m.free && m.free.badge !== "paid"),
    [filteredModels]
  );
  const paidModels = useMemo(() => filteredModels.filter((m) => m.free?.badge === "paid"), [filteredModels]);
  const freeByBadge = useMemo(() => {
    const groups: Record<string, PublicModel[]> = { free: [], "free-local": [], "free-limited": [], "free-trial": [] };
    for (const m of freeModels) {
      const b = m.free?.badge ?? "";
      if (groups[b]) groups[b].push(m);
    }
    return groups;
  }, [freeModels]);

  const capabilityModels = useMemo(() => {
    return [...filteredModels].sort((a, b) => {
      const ra = STATUS_RANK[reports[a.id]?.status ?? "untested"] ?? 2;
      const rb = STATUS_RANK[reports[b.id]?.status ?? "untested"] ?? 2;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name);
    });
  }, [filteredModels, reports]);

  const installedNames = useMemo(() => new Set((ollama?.models ?? []).map((m) => m.name.toLowerCase())), [ollama]);
  const totalMemGb = ollama?.hardware?.totalMemGb ?? 0;

  const renderModelCard = (m: PublicModel) => {
    const isDefault = prefs?.default_model_id === m.id;
    const free = m.free;
    return (
      <article key={m.id} className="flex flex-col gap-2.5 rounded-2xl border border-ink-700 bg-ink-850 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="truncate text-sm font-semibold text-fg">{m.name}</h4>
              {free && (
                <span className={cn("rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide", freeBadgeClass(free.badge))}>
                  {free.label}
                </span>
              )}
              {!m.available && (
                <span className="rounded-md border border-ink-600 bg-ink-900 px-1.5 py-0.5 text-[10px] text-muted">unavailable</span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-muted/80">
              {providerName(m.provider)} · {m.id} · {formatContext(m.contextWindow)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {(m.capabilities ?? []).includes("vision") && (
              <span className="inline-flex items-center gap-1 rounded-md border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-300">
                <Eye className="h-3 w-3" /> Vision
              </span>
            )}
            {(m.capabilities ?? []).includes("tools") && (
              <span className="inline-flex items-center gap-1 rounded-md border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-[10px] font-medium text-violet-200">
                <Wrench className="h-3 w-3" /> Tools
              </span>
            )}
          </div>
        </div>
        <p className="text-xs text-muted">{m.description}</p>
        {free && (
          <div className="rounded-xl border border-ink-700/80 bg-ink-900/60 p-2.5 text-[11px] leading-relaxed">
            <p className="text-fg/90">
              <span className="font-semibold">Why free: </span>
              {free.basis}
            </p>
            <p className="mt-1 text-muted">
              <span className="font-semibold text-muted">Limitations: </span>
              {free.limitations}
            </p>
            {free.blockedInFreeMode && (
              <p className="mt-1 font-medium text-amber-300">Blocked when FREE MODE is on.</p>
            )}
          </div>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            disabled={busyId === m.id || !m.available}
            onClick={() => void setDefault(m.id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition",
              isDefault
                ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                : "border-ink-700 bg-ink-900 text-muted hover:text-fg",
              (!m.available || busyId === m.id) && "opacity-50"
            )}
          >
            {busyId === m.id ? <Spinner /> : isDefault ? <Check className="h-3.5 w-3.5" /> : <Star className="h-3.5 w-3.5" />}
            {isDefault ? "Default model" : "Set default"}
          </button>
          {!m.available && !m.local && (
            <span className="text-[11px] text-muted/70">
              Needs provider key or free relay.
            </span>
          )}
        </div>
      </article>
    );
  };

  const renderCapabilityRow = (m: PublicModel) => {
    const r = reports[m.id];
    const status = r?.status ?? "untested";
    const isTesting = Boolean(testing[m.id]);
    const isLocal = m.local === true || m.provider === "ollama";
    const localTestDisabled = isLocal && !bridgeOllama && !(ollama?.source === "server" && ollama.reachable);
    const chips = modelCapabilityChips(r, m);
    const vision = r ? r.flags.vision : (m.capabilities ?? []).includes("vision");
    const toolDeclared = (m.capabilities ?? []).includes("tools");
    return (
      <article key={m.id} className="rounded-2xl border border-ink-700 bg-ink-850 p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-sm font-semibold text-fg">{m.name}</h4>
              <span className={cn("rounded-md border px-2 py-0.5 text-[10px] font-semibold tracking-wide", STATUS_CHIP[status])}>
                {r?.label ?? "GRAY — NO COMPUTER CONTROL (untested)"}
              </span>
              {r?.stale && (
                <span className="rounded-md border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] text-amber-300">
                  config changed — retest
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-muted">
              {providerName(m.provider)} · Vision: <span className="text-fg/90">{vision ? "Yes" : "No"}</span> · Tool calling:{" "}
              <span className="text-fg/90">
                {r ? `${r.toolProtocolVerified ? "Verified" : "Not working"} (${toolDeclared ? "declared" : "not declared"})` : `${toolDeclared ? "Declared" : "Not declared"} — not tested`}
              </span>{" "}
              · Last test: <span className="text-fg/90">{timeAgo(r?.lastTestedAt)}</span>
            </p>
            {r?.testDetail && <p className="mt-1 text-[11px] text-muted/85">Probe: {r.testDetail}</p>}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1.5">
            <button
              type="button"
              disabled={isTesting || localTestDisabled}
              onClick={() => void runCapabilityTest(m)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg border border-violet-500/45 bg-violet-500/10 px-2.5 py-1.5 text-xs font-medium text-violet-200 transition hover:bg-violet-500/20",
                (isTesting || localTestDisabled) && "cursor-not-allowed opacity-50"
              )}
              title={localTestDisabled ? "Open the Nexus desktop app (with Ollama running) to test local models" : "Runs a live tool-call probe and, in the desktop app, a real execution test"}
            >
              {isTesting ? <Spinner /> : <Zap className="h-3.5 w-3.5" />}
              {isTesting ? "Testing…" : r ? "Retest capability" : "Test capability"}
            </button>
            {localTestDisabled && <span className="text-[10px] text-muted/70">Requires desktop app + Ollama</span>}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <span
              key={c.label}
              className={cn(
                "rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                c.on
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-ink-700 bg-ink-900 text-muted/60"
              )}
            >
              {c.on ? "✓" : "—"} {c.label}
            </span>
          ))}
        </div>

        {r && r.limitations.length > 0 && (
          <ul className="mt-2.5 list-disc space-y-0.5 pl-4 text-[11px] text-muted">
            {r.limitations.slice(0, 4).map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        )}
        {testErrors[m.id] && (
          <p className="mt-2 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200">
            Test failed: {testErrors[m.id]}
          </p>
        )}
      </article>
    );
  };

  if (loading) {
    return (
      <div className="flex min-h-[360px] items-center justify-center">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-7 px-1 pb-16">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Models</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-muted">
            Genuinely free models, honest capability labels, local Ollama models, and verified computer-control tests.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted/70" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models, providers, badges…"
              className="w-60 rounded-xl border border-ink-700 bg-ink-850 py-2 pl-8 pr-3 text-xs text-fg outline-none placeholder:text-muted/60 focus:border-violet-500/60"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              void loadCapabilities();
              void refreshOllama();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-ink-700 bg-ink-850 px-3 py-2 text-xs font-medium text-muted hover:text-fg"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </button>
        </div>
      </header>

      {error && (
        <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-sm text-red-200">{error}</p>
      )}

      {/* FREE MODE banner */}
      <section
        className={cn(
          "flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4",
          prefs?.free_mode ? "border-emerald-500/45 bg-emerald-500/[0.07]" : "border-ink-700 bg-ink-850"
        )}
      >
        <div className="flex items-center gap-3">
          <Gift className={cn("h-5 w-5", prefs?.free_mode ? "text-emerald-300" : "text-violet-300")} />
          <div>
            <p className="text-sm font-semibold">
              FREE MODE is {prefs?.free_mode ? "ON — paid inference is blocked" : "OFF"}
            </p>
            <p className="text-xs text-muted">
              {prefs?.free_mode
                ? "Paid keys and trial credits cannot be used. Auto free selection picks a compatible free model when needed."
                : "Turn it on in Settings → Free models to guarantee Nexus never sends a request to a paid API."}
            </p>
          </div>
        </div>
        <Link
          href="/settings/free"
          className="rounded-lg border border-violet-500/45 bg-violet-500/10 px-3 py-1.5 text-xs font-medium text-violet-200 hover:bg-violet-500/20"
        >
          Free Mode settings →
        </Link>
      </section>

      {/* ============ FREE AI MODELS ============ */}
      <section className="space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Gift className="h-5 w-5 text-emerald-400" /> FREE AI MODELS
          </h2>
          <p className="mt-1 text-xs text-muted">
            Only models that can genuinely be used without payment through the currently configured access method appear here.
            Paid models are never relabelled as free.
          </p>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
          {FREE_ORDER.map((b) => (
            <div key={b.badge} className="rounded-xl border border-ink-700 bg-ink-850 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className={cn("rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide", freeBadgeClass(b.badge))}>
                  {b.label}
                </span>
                <span className="text-xs font-semibold tabular-nums text-fg">
                  {models.filter((m) => m.free?.badge === b.badge).length}
                </span>
              </div>
              <p className="mt-2 text-[11px] leading-snug text-muted">{b.description}</p>
            </div>
          ))}
        </div>

        {(["free", "free-local", "free-limited", "free-trial"] as const).map((badge) => {
          const list = freeByBadge[badge] ?? [];
          if (list.length === 0) return null;
          const meta = FREE_ORDER.find((b) => b.badge === badge)!;
          return (
            <div key={badge} className="space-y-2.5">
              <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted">
                <span className={cn("rounded border px-1.5 py-0.5 text-[10px] font-semibold", freeBadgeClass(badge))}>{meta.label}</span>
                <span className="text-muted/70">{list.length} model{list.length === 1 ? "" : "s"}</span>
              </h3>
              <div className="grid gap-3 md:grid-cols-2">
                {list.map((m) => renderModelCard(m))}
              </div>
            </div>
          );
        })}
        {freeModels.length === 0 && (
          <p className="rounded-xl border border-ink-700 bg-ink-850 p-4 text-sm text-muted">
            No free models match your search.
          </p>
        )}
      </section>

      {/* ============ LOCAL AI MODELS — OLLAMA ============ */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
              <HardDrive className="h-5 w-5 text-sky-400" /> LOCAL AI MODELS — OLLAMA
              <span className={cn("rounded-md border px-1.5 py-0.5 text-[10px] font-semibold tracking-wide", freeBadgeClass("free-local"))}>
                BLUE — FREE LOCAL
              </span>
            </h2>
            <p className="mt-1 max-w-3xl text-xs text-muted">
              Run open-weight models on your own Windows PC. No external API fee, works offline, and nothing is ever
              downloaded without your explicit approval. Chat, coding, reasoning, vision and file analysis depend on the model you pick.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void refreshOllama()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-ink-700 bg-ink-850 px-3 py-1.5 text-xs font-medium text-muted hover:text-fg"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Check connection
            </button>
            {desktopAvailable && !ollama?.reachable && (
              <button
                type="button"
                disabled={ollamaBusy === "install"}
                onClick={() => void installOllama()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
              >
                {ollamaBusy === "install" ? <Spinner /> : <Download className="h-3.5 w-3.5" />}
                Install Ollama
              </button>
            )}
            <a
              href="https://ollama.com/download/windows"
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-ink-700 bg-ink-850 px-3 py-1.5 text-xs font-medium text-muted hover:text-fg"
            >
              Official download ↗
            </a>
          </div>
        </div>

        {ollamaMsg && (
          <p
            className={cn(
              "rounded-xl border px-3.5 py-2 text-sm",
              ollamaMsg.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-200"
                : "border-red-500/40 bg-red-500/10 text-red-200"
            )}
          >
            {ollamaMsg.text}
          </p>
        )}

        <div
          className={cn(
            "rounded-2xl border p-4",
            ollama?.reachable ? "border-sky-500/40 bg-sky-500/[0.05]" : "border-ink-700 bg-ink-850"
          )}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {ollama?.reachable ? (
                <Check className="mt-0.5 h-4 w-4 text-emerald-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 text-amber-300" />
              )}
              <div>
                <p className="text-sm font-medium">
                  {ollama?.reachable
                    ? `Connected — Ollama ${ollama.version ?? ""} at ${ollama.baseUrl ?? "http://127.0.0.1:11434"}`
                    : "Ollama is not connected"}
                </p>
                <p className="mt-0.5 text-xs text-muted">
                  {ollama?.reachable
                    ? `${(ollama.models ?? []).length} model${(ollama.models ?? []).length === 1 ? "" : "s"} installed locally.`
                    : ollama?.error ||
                      "Ollama is not reachable. Install it on this computer and start it once, then check the connection. On the web app, local models stream through the Nexus desktop app."}
                </p>
              </div>
            </div>
            {ollama?.hardware && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900 px-2 py-1">
                  <Cpu className="h-3 w-3" /> {ollama.hardware.cpus ?? "?"} CPUs
                </span>
                <span className="inline-flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900 px-2 py-1">
                  RAM {ollama.hardware.totalMemGb ?? "?"} GB (free {ollama.hardware.freeMemGb ?? "?"} GB)
                </span>
                {(ollama.hardware.gpus ?? []).map((g) => (
                  <span key={g.name} className="inline-flex items-center gap-1 rounded-md border border-ink-700 bg-ink-900 px-2 py-1">
                    GPU: {g.name}
                    {g.vramGb ? ` (${g.vramGb} GB)` : ""}
                  </span>
                ))}
              </div>
            )}
          </div>

          {(ollama?.models ?? []).length > 0 && (
            <div className="mt-4 space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted">Installed on this computer</h3>
              <div className="grid gap-2 md:grid-cols-2">
                {(ollama?.models ?? []).map((lm) => {
                  const modelId = `ollama:${lm.name}`;
                  const isDefault = prefs?.default_model_id === modelId;
                  const rep = reports[modelId];
                  const removing = ollamaBusy === `remove:${lm.name}`;
                  return (
                    <div key={lm.name} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-ink-700 bg-ink-900/70 px-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-fg">{lm.name}</p>
                        <p className="text-[11px] text-muted">
                          {formatBytes(lm.sizeBytes)}
                          {lm.parameters ? ` · ${lm.parameters}` : ""}
                          {lm.quantization ? ` · ${lm.quantization}` : ""}
                          {lm.family ? ` · ${lm.family}` : ""}
                        </p>
                        <div className="mt-1">
                          <OllamaStatusChip status={rep?.status ?? "untested"} />
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyId === modelId}
                          onClick={() => void setDefault(modelId)}
                          className={cn(
                            "rounded-lg border px-2 py-1 text-[11px] font-medium",
                            isDefault
                              ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                              : "border-ink-700 bg-ink-850 text-muted hover:text-fg"
                          )}
                        >
                          {isDefault ? "Default" : "Use"}
                        </button>
                        <button
                          type="button"
                          disabled={removing}
                          onClick={() => void removeModel(lm.name)}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-500/5 px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/15 disabled:opacity-50"
                        >
                          {removing ? <Spinner /> : <Trash2 className="h-3 w-3" />} Remove
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted">
            Compatible local models — hardware requirements
          </h3>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {catalog.map((entry) => {
              const installed = installedNames.has(entry.tag.toLowerCase()) || installedNames.has(`${entry.tag.toLowerCase()}:latest`);
              const progress = pullState[entry.tag];
              const downloading = Boolean(progress && !progress.done);
              const fits = totalMemGb > 0 ? totalMemGb >= entry.minRamGb : null;
              const comfortable = totalMemGb > 0 ? totalMemGb >= entry.recommendedRamGb : null;
              const busyThis = ollamaBusy === entry.tag;
              return (
                <article key={entry.tag} className="flex flex-col gap-2 rounded-2xl border border-ink-700 bg-ink-850 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="truncate text-sm font-semibold text-fg">{entry.name}</h4>
                      <p className="text-[11px] text-muted/80">{entry.tag} · {entry.family} · {entry.license}</p>
                    </div>
                    <span className={cn("shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold", freeBadgeClass("free-local"))}>
                      FREE LOCAL
                    </span>
                  </div>
                  <p className="text-xs text-muted">{entry.description}</p>
                  <div className="flex flex-wrap gap-1.5 text-[10px]">
                    <span className="rounded-md border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-muted">Download ~{entry.sizeGb} GB</span>
                    <span className="rounded-md border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-muted">Min RAM {entry.minRamGb} GB</span>
                    <span className="rounded-md border border-ink-700 bg-ink-900 px-1.5 py-0.5 text-muted">Recommended {entry.recommendedRamGb} GB</span>
                    {entry.capabilities.includes("vision") && (
                      <span className="rounded-md border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-sky-300">Vision</span>
                    )}
                    {entry.capabilities.includes("tools") && (
                      <span className="rounded-md border border-violet-500/40 bg-violet-500/10 px-1.5 py-0.5 text-violet-200">Tools</span>
                    )}
                  </div>
                  {fits !== null && (
                    <p className={cn("text-[11px] font-medium", comfortable ? "text-emerald-300" : fits ? "text-amber-300" : "text-red-300")}>
                      {comfortable
                        ? `Runs comfortably on this PC (${totalMemGb} GB RAM detected).`
                        : fits
                          ? `Fits this PC (${totalMemGb} GB RAM) — close other apps for best speed.`
                          : `Needs at least ${entry.minRamGb} GB RAM; this PC reports ${totalMemGb} GB (it will be slow or fail).`}
                    </p>
                  )}
                  {downloading && (
                    <div className="space-y-1">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-ink-800">
                        <div
                          className="h-full rounded-full bg-sky-400 transition-all"
                          style={{ width: `${Math.max(2, Math.min(100, progress?.percent ?? 0))}%` }}
                        />
                      </div>
                      <p className="text-[11px] text-muted">
                        {progress?.status || "Downloading…"}
                        {typeof progress?.percent === "number" ? ` · ${progress.percent.toFixed(0)}%` : ""}
                        {progress?.completed && progress?.total ? ` · ${formatBytes(progress.completed)} / ${formatBytes(progress.total)}` : ""}
                      </p>
                    </div>
                  )}
                  {progress?.done && progress.error && (
                    <p className="text-[11px] text-red-300">{progress.error}</p>
                  )}
                  <div className="mt-auto flex items-center gap-2 pt-1">
                    {installed ? (
                      <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/45 bg-emerald-500/10 px-2.5 py-1.5 text-xs font-medium text-emerald-300">
                        <Check className="h-3.5 w-3.5" /> Installed
                      </span>
                    ) : downloading ? (
                      <button
                        type="button"
                        onClick={() => void cancelPull(entry.tag)}
                        className="rounded-lg border border-ink-700 bg-ink-900 px-2.5 py-1.5 text-xs font-medium text-muted hover:text-fg"
                      >
                        Cancel download
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busyThis || downloading || !(bridgeOllama || (ollama?.source === "server" && ollama.reachable))}
                        onClick={() => void pullModel(entry)}
                        title={
                          bridgeOllama || (ollama?.source === "server" && ollama.reachable)
                            ? "Downloads only when you click and confirm"
                            : "Open the Nexus desktop app with Ollama connected to download models"
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/45 bg-sky-500/10 px-2.5 py-1.5 text-xs font-medium text-sky-200 hover:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        {busyThis ? <Spinner /> : <Download className="h-3.5 w-3.5" />}
                        Download {entry.sizeGb} GB
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <p className="mt-2 text-[11px] text-muted/80">
            {desktopAvailable
              ? "Models download through the Ollama runtime on this computer. Nexus never auto-downloads a model."
              : "Local models stream directly from your computer when you use the Nexus desktop app. On the web app, local models require a self-hosted server with OLLAMA_BASE_URL configured."}
          </p>
        </div>
      </section>

      {/* ============ COMPUTER CONTROL CAPABILITIES ============ */}
      <section className="space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-semibold tracking-tight">
            <Shield className="h-5 w-5 text-violet-300" /> COMPUTER CONTROL CAPABILITIES
          </h2>
          <p className="mt-1 max-w-3xl text-xs text-muted">
            Every model is tested with a real tool-use probe: the provider must respond, the model must emit a valid
            <code className="mx-1 rounded bg-ink-800 px-1 py-0.5 text-[10px]">nexus-tool</code> call with the exact
            arguments, and — for GREEN — Nexus must actually execute tools on the desktop. Generating code or answering
            questions never counts. Results are cached and invalidated when the model/provider configuration changes.
          </p>
          <div className="mt-2 flex flex-wrap gap-2 text-[10px]">
            <span className={cn("rounded-md border px-2 py-0.5 font-semibold", STATUS_CHIP.ready)}>GREEN — COMPUTER CONTROL READY</span>
            <span className={cn("rounded-md border px-2 py-0.5 font-semibold", STATUS_CHIP.limited)}>YELLOW — LIMITED COMPUTER CONTROL</span>
            <span className={cn("rounded-md border px-2 py-0.5 font-semibold", STATUS_CHIP.none)}>GRAY — NO COMPUTER CONTROL</span>
            <span className={cn("rounded-md border px-2 py-0.5 font-semibold", STATUS_CHIP.unsupported)}>RED — UNSUPPORTED OR FAILED</span>
          </div>
        </div>

        {!desktopAvailable && (
          <p className="rounded-xl border border-amber-500/35 bg-amber-500/[0.07] px-3.5 py-2.5 text-xs text-amber-200">
            You are on the web app: models can be verified up to YELLOW (tool protocol works). GREEN requires the Nexus
            desktop app so Nexus can execute the model&apos;s tool calls on Windows. A desktop test automatically upgrades
            a passing model to GREEN.
          </p>
        )}

        <div className="space-y-3">
          {capabilityModels.map((m) => renderCapabilityRow(m))}
          {capabilityModels.length === 0 && (
            <p className="rounded-xl border border-ink-700 bg-ink-850 p-4 text-sm text-muted">No models match your search.</p>
          )}
        </div>
      </section>

      {/* ============ PAID (optional) ============ */}
      {paidModels.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-lg font-semibold tracking-tight">PAID MODELS — optional</h2>
            <p className="mt-1 text-xs text-muted">
              These use a configured paid provider key. They are never advertised as free, and FREE MODE blocks them.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">{paidModels.map((m) => renderModelCard(m))}</div>
        </section>
      )}
    </div>
  );
}
