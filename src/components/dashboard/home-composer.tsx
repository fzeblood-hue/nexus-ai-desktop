"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AudioLines,
  ChevronDown,
  FileText,
  Loader2,
  Mic,
  Plus,
  X
} from "lucide-react";
import type { PublicModel } from "@/lib/types";
import { apiFetch } from "@/lib/client-api";
import { compressImageFile } from "@/lib/image";
import { queuePendingChat, type PendingAttachment } from "@/lib/pending-chat";
import {
  createRecognizer,
  recorderSupported,
  speechInputSupported,
  startWavRecording,
  transcribeAudio,
  type SpeechRecognizer,
  type WavRecorder
} from "@/lib/voice";

const MAX_IMAGES = 6;
const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

/**
 * ChatGPT-style composer for the dashboard: attach, type or dictate a prompt,
 * pick Auto or a specific model, then hand the whole request to ChatView.
 */
export function HomeComposer({
  models,
  initialModel
}: {
  models: PublicModel[];
  initialModel: string | null;
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [launching, setLaunching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);

  const usable = models.filter((m) => m.available);
  const [selectedId, setSelectedId] = useState<string>(() => {
    if (initialModel && models.some((m) => m.id === initialModel && m.available)) return initialModel;
    return "";
  });
  const [savingModel, setSavingModel] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<SpeechRecognizer | null>(null);
  const wavRef = useRef<WavRecorder | null>(null);
  const dictBaseRef = useRef("");
  const speechDeadRef = useRef(false);
  const launchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  const selectedModel = usable.find((m) => m.id === selectedId) ?? null;
  const chosenModelId = selectedModel?.id ?? usable[0]?.id ?? null;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (launchTimerRef.current) clearTimeout(launchTimerRef.current);
      const rec = recRef.current;
      if (!rec) return;
      recRef.current = null;
      try {
        if (rec.abort) rec.abort();
        else rec.stop();
      } catch {
        // ignore
      }
      try {
        wavRef.current?.cancel();
      } catch {
        // ignore
      }
      wavRef.current = null;
    };
  }, []);

  // Close the model menu on outside click / Escape.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: PointerEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const autoGrow = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  };

  const chooseModel = async (nextId: string) => {
    setMenuOpen(false);
    if (nextId === selectedId) return;
    const previous = selectedId;
    setSelectedId(nextId);
    setSavingModel(true);
    setError(null);
    try {
      await apiFetch("/api/preferences", {
        method: "PATCH",
        body: JSON.stringify({ default_model_id: nextId || null })
      });
      router.refresh();
    } catch (e) {
      setSelectedId(previous);
      setError(e instanceof Error ? e.message : "Couldn't save the default model.");
    } finally {
      setSavingModel(false);
    }
  };

  async function finishBlob(blob: Blob) {
    setTranscribing(true);
    try {
      const res = await transcribeAudio(blob);
      if (!mountedRef.current) return;
      if (res.error || !res.text) {
        setError(res.error || "Didn't catch any words — try again.");
        return;
      }
      setValue((prev) => [prev.trim(), res.text].filter(Boolean).join(" "));
    } catch {
      if (mountedRef.current) setError("Couldn't transcribe that recording.");
    } finally {
      if (mountedRef.current) setTranscribing(false);
    }
  }

  async function startRecorderFallback() {
    if (!recorderSupported()) {
      setError("Voice input isn't supported in this browser. Use Chrome or Edge, or type instead.");
      return;
    }
    try {
      const rec: WavRecorder = await startWavRecording({
        autoStop: true,
        maxMs: 60000,
        silenceMs: 1600,
        onAutoStop: (blob) => {
          if (wavRef.current !== rec) return;
          wavRef.current = null;
          if (!mountedRef.current) return;
          setListening(false);
          void finishBlob(blob);
        }
      });
      if (!mountedRef.current) {
        rec.cancel();
        return;
      }
      wavRef.current = rec;
      setListening(true);
    } catch {
      if (mountedRef.current) setError("Couldn't access the microphone — check browser permissions.");
    }
  }

  const stopListening = () => {
    const rec = recRef.current;
    if (rec) {
      recRef.current = null;
      setListening(false);
      try {
        rec.stop();
      } catch {
        // ignore
      }
      return;
    }
    const wav = wavRef.current;
    if (wav) {
      wavRef.current = null;
      setListening(false);
      void wav.stop().then((blob) => {
        if (mountedRef.current) void finishBlob(blob);
      });
    }
  };

  const toggleMic = () => {
    if (listening) {
      stopListening();
      return;
    }
    if (transcribing) return;
    setError(null);
    dictBaseRef.current = value.trim();
    if (!speechDeadRef.current && speechInputSupported()) {
      const rec = createRecognizer();
      if (rec) {
        recRef.current = rec;
        rec.lang = "en-US";
        rec.continuous = true;
        rec.interimResults = true;
        rec.maxAlternatives = 1;
        rec.onstart = () => {
          if (mountedRef.current) setListening(true);
        };
        rec.onresult = (event) => {
          let finals = "";
          let interim = "";
          for (let i = 0; i < event.results.length; i++) {
            const result = event.results[i];
            const text = result[0]?.transcript ?? "";
            if (result.isFinal) finals += text;
            else interim += text;
          }
          setValue([dictBaseRef.current, finals.trim(), interim.trim()].filter(Boolean).join(" "));
        };
        rec.onerror = (event) => {
          const err = event.error ?? "";
          if (err === "network" || err === "language-not-supported" || err === "service-not-allowed") {
            speechDeadRef.current = true;
            if (recRef.current === rec) {
              recRef.current = null;
              setListening(false);
              void startRecorderFallback();
            }
            return;
          }
          if (err === "not-allowed" || err === "service-not-allowed") {
            setListening(false);
            setError("Microphone access was blocked — allow the mic in your browser settings.");
          } else if (err === "audio-capture") {
            setListening(false);
            setError("No microphone was found — plug one in or type instead.");
          }
        };
        rec.onend = () => {
          if (recRef.current === rec) {
            recRef.current = null;
            if (mountedRef.current) setListening(false);
          }
        };
        try {
          rec.start();
          return;
        } catch {
          recRef.current = null;
          speechDeadRef.current = true;
        }
      }
    }
    void startRecorderFallback();
  };

  async function handleFiles(files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    setError(null);
    setUploading(true);
    let imageCount = attachments.filter((a) => a.kind === "image").length;
    try {
      for (const file of Array.from(files)) {
        if (file.type.startsWith("image/")) {
          if (file.size > MAX_IMAGE_BYTES) {
            setError(`${file.name || "Image"} is too large (max 15 MB).`);
            continue;
          }
          if (imageCount >= MAX_IMAGES) {
            setError(`Up to ${MAX_IMAGES} images per message.`);
            continue;
          }
          try {
            const dataUrl = await compressImageFile(file);
            imageCount += 1;
            setAttachments((prev) => [
              ...prev,
              { id: crypto.randomUUID(), kind: "image", name: file.name || "image", dataUrl }
            ]);
          } catch {
            setError(`Couldn't read ${file.name || "that image"}.`);
          }
          continue;
        }

        const form = new FormData();
        form.append("file", file);
        const res = await apiFetch<{
          file: { id: string; filename: string; mime_type: string };
          text: string | null;
          dataUrl: string | null;
        }>("/api/upload", { method: "POST", body: form });

        if (res.dataUrl) {
          if (imageCount >= MAX_IMAGES) {
            setError(`Up to ${MAX_IMAGES} images per message.`);
          } else {
            imageCount += 1;
            setAttachments((prev) => [
              ...prev,
              { id: res.file.id, kind: "image", name: res.file.filename, dataUrl: res.dataUrl ?? undefined }
            ]);
          }
        } else if (res.text !== null) {
          setAttachments((prev) => [
            ...prev,
            { id: res.file.id, kind: "text", name: res.file.filename, text: res.text ?? undefined }
          ]);
        } else {
          setAttachments((prev) => [...prev, { id: res.file.id, kind: "other", name: res.file.filename }]);
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  const launch = (extra?: { voice?: boolean }) => {
    if (uploading || launching) return;
    const prompt = value.trim();
    const voice = extra?.voice === true;
    if (!voice && !prompt && attachments.length === 0) {
      textareaRef.current?.focus();
      return;
    }
    if (listening) stopListening();
    setLaunching(true);
    if (launchTimerRef.current) clearTimeout(launchTimerRef.current);
    launchTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setLaunching(false);
    }, 4000);
    queuePendingChat({
      prompt: voice ? "" : prompt,
      attachments: voice ? [] : attachments,
      modelId: chosenModelId,
      voice
    });
    router.push("/chat");
  };

  const busy = uploading || transcribing;
  const canSend = !busy && (value.trim().length > 0 || attachments.length > 0);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      launch();
    }
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const files = e.clipboardData?.files;
    if (files && files.length > 0 && Array.from(files).some((f) => f.type.startsWith("image/"))) {
      e.preventDefault();
      void handleFiles(files);
    }
  };

  const groups = Array.from(new Set(usable.map((m) => m.provider)));

  return (
    <div className="mx-auto w-full max-w-4xl px-5 pt-6 sm:px-8">
      <div
        className="animate-fade-up relative rounded-[28px] border border-ink-600/70 bg-ink-800/95 p-2 shadow-[0_20px_55px_-28px_rgba(0,0,0,0.95)] backdrop-blur-xl transition-colors focus-within:border-ink-500"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer?.files?.length) void handleFiles(e.dataTransfer.files);
        }}
      >
        {attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 px-1.5 pb-1 pt-1.5">
            {attachments.map((a) => (
              <span
                key={a.id}
                className="relative flex items-center gap-2 rounded-2xl border border-ink-600/70 bg-ink-750 py-1.5 pl-1.5 pr-9 text-xs"
              >
                {a.kind === "image" && a.dataUrl ? (
                  <img src={a.dataUrl} alt={a.name} className="h-10 w-10 rounded-xl object-cover" />
                ) : (
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink-700 text-muted">
                    <FileText className="h-4 w-4" />
                  </span>
                )}
                <span className="max-w-[150px] truncate text-fg/90">{a.name}</span>
                <button
                  type="button"
                  aria-label={`Remove ${a.name}`}
                  onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== a.id))}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-muted transition hover:bg-ink-700 hover:text-fg"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}

        <div className="flex items-end gap-1.5">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={uploading}
            title="Attach files or photos"
            aria-label="Attach files or photos"
            className="mb-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-fg/85 transition hover:bg-ink-700 hover:text-fg disabled:opacity-50"
          >
            {uploading ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
          </button>
          <input
            ref={fileRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              void handleFiles(e.target.files);
              e.target.value = "";
            }}
          />

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(null);
              autoGrow();
            }}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            rows={1}
            aria-label="Ask Nexus"
            placeholder={
              listening
                ? "Listening…"
                : transcribing
                  ? "Transcribing…"
                  : "Ask Nexus"
            }
            className="max-h-40 min-h-10 flex-1 resize-none self-center bg-transparent px-1.5 py-2 text-[15px] leading-6 text-fg placeholder:text-muted/70 focus:outline-none"
          />

          <div ref={menuRef} className="relative mb-0.5 flex shrink-0 items-center gap-0.5">
            {menuOpen && (
              <div
                role="listbox"
                aria-label="Model"
                className="absolute right-0 top-full z-40 mt-3 max-h-80 w-80 overflow-y-auto rounded-2xl border border-ink-700 bg-ink-900/95 p-1.5 shadow-[0_24px_60px_-18px_rgba(0,0,0,0.95)] backdrop-blur-xl"
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={selectedId === ""}
                  onClick={() => void chooseModel("")}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                    selectedId === "" ? "bg-ink-750 text-fg" : "text-fg/85 hover:bg-ink-800"
                  }`}
                >
                  <span>
                    <span className="block font-medium">Auto</span>
                    <span className="mt-0.5 block text-xs text-muted">
                      Let Nexus pick the best model{usable[0] ? ` — ${usable[0].name} first` : ""}
                    </span>
                  </span>
                </button>
                {groups.map((provider) => (
                  <div key={provider} className="mt-1">
                    <p className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted">
                      {provider}
                    </p>
                    {usable
                      .filter((m) => m.provider === provider)
                      .map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          role="option"
                          aria-selected={selectedId === m.id}
                          onClick={() => void chooseModel(m.id)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition ${
                            selectedId === m.id ? "bg-ink-750 text-fg" : "text-fg/85 hover:bg-ink-800"
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-medium">{m.name}</span>
                            {m.description && (
                              <span className="mt-0.5 block truncate text-xs text-muted">{m.description}</span>
                            )}
                          </span>
                          {selectedId === m.id && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400" />}
                        </button>
                      ))}
                  </div>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="listbox"
              aria-expanded={menuOpen}
              title="Default model"
              className="flex h-10 items-center gap-1 rounded-full px-3 text-sm text-fg/85 transition hover:bg-ink-700 hover:text-fg"
            >
              {savingModel ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <span className="max-w-[130px] truncate">{selectedModel?.name ?? "Auto"}</span>
              )}
              <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>

            <button
              type="button"
              onClick={toggleMic}
              disabled={transcribing || uploading}
              title={
                listening
                  ? "Stop dictation"
                  : transcribing
                    ? "Transcribing…"
                    : "Dictate with your voice"
              }
              aria-label={listening ? "Stop dictation" : "Dictate with your voice"}
              aria-pressed={listening}
              className={`flex h-10 w-10 items-center justify-center rounded-full transition disabled:opacity-50 ${
                listening ? "bg-red-500/20 text-red-300" : "text-fg/85 hover:bg-ink-700 hover:text-fg"
              }`}
            >
              {transcribing ? (
                <Loader2 className="h-[18px] w-[18px] animate-spin" />
              ) : (
                <Mic className="h-[18px] w-[18px]" />
              )}
            </button>

            <button
              type="button"
              onClick={() => launch(canSend ? undefined : { voice: true })}
              disabled={busy || launching}
              title={canSend ? "Send" : "Start voice chat"}
              aria-label={canSend ? "Send message" : "Start voice chat"}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-[#2f7df6] text-white shadow-[0_6px_20px_-6px_rgba(47,125,246,0.95)] transition hover:bg-[#4a8cfa] active:scale-95 disabled:cursor-default disabled:bg-ink-700 disabled:text-muted disabled:shadow-none"
            >
              <AudioLines className="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>

      {error && (
        <p className="mt-2 px-2 text-xs text-red-400" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
