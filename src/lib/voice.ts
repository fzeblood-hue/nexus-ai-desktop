"use client";

/**
 * Browser voice helpers: Web Speech recognition (dictation + voice chat) and
 * speech synthesis (speaking replies out loud). Everything is feature-detected
 * so unsupported browsers simply report "not supported" instead of crashing.
 */

export interface SpeechResultAlt {
  transcript: string;
}

export interface SpeechResultItem {
  isFinal: boolean;
  0: SpeechResultAlt;
  length: number;
}

export interface SpeechResultEvent {
  resultIndex: number;
  results: ArrayLike<SpeechResultItem>;
}

export interface SpeechErrorEvent {
  error?: string;
  message?: string;
}

export interface SpeechRecognizer {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: ((event: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

type RecognizerCtor = new () => SpeechRecognizer;

function recognizerCtor(): RecognizerCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognizerCtor;
    webkitSpeechRecognition?: RecognizerCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechInputSupported(): boolean {
  return recognizerCtor() !== null;
}

export function createRecognizer(): SpeechRecognizer | null {
  const Ctor = recognizerCtor();
  if (!Ctor) return null;
  try {
    return new Ctor();
  } catch {
    return null;
  }
}

export function speechOutputSupported(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && typeof window.speechSynthesis?.speak === "function";
}

/** Turn a markdown reply into clean spoken text (no code fences, symbols, URLs). */
export function cleanForSpeech(markdown: string): string {
  let text = markdown;
  // Drop fenced code blocks entirely — reading code aloud is useless noise.
  text = text.replace(/```[\s\S]*?```/g, " (code block) ");
  // Inline code: keep words only.
  text = text.replace(/`([^`]+)`/g, "$1");
  // Images / links -> labels only.
  text = text.replace(/!\[[^\]]*\]\([^)]*\)/g, " ");
  text = text.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  // Raw URLs.
  text = text.replace(/https?:\/\/\S+/g, " link ");
  // Headings, blockquotes, list markers, emphasis, table pipes.
  text = text.replace(/^[ \t]*#{1,6}[ \t]+/gm, "");
  text = text.replace(/^[ \t]*>[ \t]?/gm, "");
  text = text.replace(/^[ \t]*[-*+][ \t]+/gm, "");
  text = text.replace(/^[ \t]*\d+[.)][ \t]+/gm, "");
  text = text.replace(/[*_~|>#]+/g, " ");
  // Collapse whitespace.
  text = text.replace(/\s+/g, " ").trim();
  if (text.length > 1200) {
    const cut = text.slice(0, 1200);
    const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    text = (lastStop > 400 ? cut.slice(0, lastStop + 1) : cut) + " …";
  }
  return text;
}

/* One voice for the whole session — picked once, then reused for every utterance. */
let cachedVoice: SpeechSynthesisVoice | null = null;
let voicesBound = false;

function chooseVoice(): SpeechSynthesisVoice | undefined {
  try {
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return undefined;
    if (cachedVoice && voices.includes(cachedVoice)) return cachedVoice;
    const preferred = [
      /google us english/i,
      /microsoft (aria|jenny|guy|zira).*natural/i,
      /samantha/i,
      /microsoft (aria|jenny|guy|zira)/i,
      /natural|neural/i
    ];
    let pick: SpeechSynthesisVoice | undefined;
    for (const re of preferred) {
      pick = voices.find((v) => /^en([-_]|$)/i.test(v.lang) && re.test(v.name));
      if (pick) break;
    }
    pick =
      pick ??
      voices.find((v) => /^en-US/i.test(v.lang)) ??
      voices.find((v) => /^en([-_]|$)/i.test(v.lang)) ??
      voices[0];
    cachedVoice = pick ?? null;
    return pick;
  } catch {
    return undefined;
  }
}

function bindVoices() {
  if (voicesBound || typeof window === "undefined" || !speechOutputSupported()) return;
  voicesBound = true;
  try {
    window.speechSynthesis.addEventListener("voiceschanged", () => {
      if (!cachedVoice) chooseVoice();
    });
    chooseVoice();
  } catch {
    // ignore
  }
}

function splitForSpeech(text: string, maxLen: number): string[] {
  const sentences = text.match(/[^.!?…]+[.!?…]*\s*/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const s of sentences) {
    if ((current + s).length > maxLen && current) {
      chunks.push(current.trim());
      current = s;
    } else {
      current += s;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.length ? chunks : [text];
}

/**
 * Speak text out loud. Returns a cancel function. `onEnd` fires when playback
 * finishes naturally (NOT when cancelled).
 */
export function speakText(
  text: string,
  handlers: { onStart?: () => void; onEnd?: () => void } = {}
): () => void {
  if (typeof window === "undefined" || !speechOutputSupported()) {
    handlers.onEnd?.();
    return () => {};
  }
  const synth = window.speechSynthesis;
  bindVoices();
  try {
    synth.cancel();
  } catch {
    // ignore
  }
  const clean = cleanForSpeech(text);
  if (!clean) {
    handlers.onEnd?.();
    return () => {};
  }
  const chunks = splitForSpeech(clean, 220);
  let cancelled = false;

  const speakChunk = (index: number) => {
    if (cancelled) return;
    if (index >= chunks.length) {
      handlers.onEnd?.();
      return;
    }
    const utt = new SpeechSynthesisUtterance(chunks[index]);
    utt.lang = "en-US";
    utt.rate = 1.05;
    utt.pitch = 1;
    const voice = chooseVoice();
    if (voice) utt.voice = voice;
    if (index === 0) {
      utt.onstart = () => {
        if (!cancelled) handlers.onStart?.();
      };
    }
    utt.onend = () => speakChunk(index + 1);
    utt.onerror = () => speakChunk(index + 1);
    try {
      synth.speak(utt);
    } catch {
      handlers.onEnd?.();
    }
  };

  speakChunk(0);

  return () => {
    cancelled = true;
    try {
      synth.cancel();
    } catch {
      // ignore
    }
  };
}

/* ------------------------------------------------------------------ */
/* Streaming speech — speak sentences as the reply arrives             */
/* ------------------------------------------------------------------ */

export interface SpeechStream {
  /** Feed raw streamed text; complete sentences are queued immediately. */
  push: (delta: string) => void;
  /** Signal the reply finished; flushes any leftover text and fires onEnd. */
  end: () => void;
  /** Stop speaking now (also used for interruptions). Never fires onEnd. */
  cancel: () => void;
}

export function createSpeechStream(
  handlers: { onStart?: () => void; onEnd?: () => void } = {}
): SpeechStream {
  if (typeof window === "undefined" || !speechOutputSupported()) {
    handlers.onEnd?.();
    return { push() {}, end() {}, cancel() {} };
  }
  const synth = window.speechSynthesis;
  bindVoices();
  try {
    synth.cancel();
  } catch {
    // ignore
  }

  let raw = "";
  const queue: string[] = [];
  let speaking = false;
  let cancelled = false;
  let ended = false;
  let started = false;

  const finishIfDone = () => {
    if (cancelled || speaking || queue.length > 0 || !ended) return;
    if (!started) {
      started = true;
      handlers.onStart?.();
    }
    handlers.onEnd?.();
  };

  const speakNext = () => {
    if (cancelled || speaking) return;
    const next = queue.shift();
    if (!next) {
      finishIfDone();
      return;
    }
    speaking = true;
    const utt = new SpeechSynthesisUtterance(next);
    utt.lang = "en-US";
    utt.rate = 1.05;
    utt.pitch = 1;
    const voice = chooseVoice();
    if (voice) utt.voice = voice;
    utt.onstart = () => {
      if (cancelled || started) return;
      started = true;
      handlers.onStart?.();
    };
    const after = () => {
      speaking = false;
      if (!cancelled) speakNext();
    };
    utt.onend = after;
    utt.onerror = after;
    try {
      synth.speak(utt);
    } catch {
      speaking = false;
      finishIfDone();
    }
  };

  const drainSentences = () => {
    const re = /[^.!?…\n]+[.!?…]+(?:\s+|$)|\n+/g;
    let lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(raw))) {
      const piece = cleanForSpeech(raw.slice(lastIndex, match.index + match[0].length));
      lastIndex = match.index + match[0].length;
      if (piece) queue.push(...splitForSpeech(piece, 220));
    }
    if (lastIndex > 0) raw = raw.slice(lastIndex);
  };

  return {
    push(delta) {
      if (cancelled || ended) return;
      raw += delta;
      // Keep unpunctuated text buffered until a sentence completes (or gets long).
      if (raw.length > 320) {
        const piece = cleanForSpeech(raw);
        raw = "";
        if (piece) queue.push(...splitForSpeech(piece, 220));
      } else {
        drainSentences();
      }
      speakNext();
    },
    end() {
      if (cancelled || ended) return;
      drainSentences();
      const rest = cleanForSpeech(raw);
      raw = "";
      if (rest) queue.push(...splitForSpeech(rest, 220));
      ended = true;
      speakNext();
      finishIfDone();
    },
    cancel() {
      if (cancelled) return;
      cancelled = true;
      queue.length = 0;
      raw = "";
      try {
        synth.cancel();
      } catch {
        // ignore
      }
    }
  };
}

/* ------------------------------------------------------------------ */
/* Local WAV recording fallback                                        */
/* ------------------------------------------------------------------ */

/** True when we can capture mic audio locally (MediaRecorder-free WAV via Web Audio). */
export function recorderSupported(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const w = window as unknown as { AudioContext?: unknown; webkitAudioContext?: unknown };
  return Boolean(navigator.mediaDevices?.getUserMedia) && Boolean(w.AudioContext || w.webkitAudioContext);
}

function encodeWav(chunks: Float32Array[], sampleRate: number): Blob {
  let length = 0;
  for (const c of chunks) length += c.length;
  const pcm = new Int16Array(length);
  let offset = 0;
  for (const c of chunks) {
    for (let i = 0; i < c.length; i++) {
      const s = Math.max(-1, Math.min(1, c[i]));
      pcm[offset++] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
  }
  const buffer = new ArrayBuffer(44 + pcm.length * 2);
  const view = new DataView(buffer);
  const writeStr = (at: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(at + i, str.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + pcm.length * 2, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, pcm.length * 2, true);
  new Uint8Array(buffer, 44).set(new Uint8Array(pcm.buffer));
  return new Blob([buffer], { type: "audio/wav" });
}

export interface WavRecorder {
  stop: () => Promise<Blob>;
  cancel: () => void;
}

export interface WavRecordingOptions {
  /** Stop automatically after a stretch of silence (voice chat mode). */
  autoStop?: boolean;
  maxMs?: number;
  silenceMs?: number;
  onAutoStop?: (blob: Blob) => void;
}

/** Capture mono PCM WAV audio from the microphone until stopped. */
export async function startWavRecording(opts: WavRecordingOptions = {}): Promise<WavRecorder> {
  if (!recorderSupported()) throw new Error("Audio recording isn't supported in this browser.");
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true }
  });
  const w = window as unknown as { AudioContext: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext!;
  let ctx: AudioContext;
  try {
    ctx = new Ctor({ sampleRate: 16000 });
  } catch {
    ctx = new Ctor();
  }
  const source = ctx.createMediaStreamSource(stream);
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const mute = ctx.createGain();
  mute.gain.value = 0;
  const chunks: Float32Array[] = [];
  const maxMs = opts.maxMs ?? 20000;
  const silenceMs = opts.silenceMs ?? 1200;
  const startedAt = Date.now();
  let speechHeard = false;
  let lastVoiceAt = 0;
  let finished = false;
  let resolveStop: ((blob: Blob) => void) | null = null;

  const cleanup = () => {
    try {
      processor.disconnect();
      source.disconnect();
      mute.disconnect();
    } catch {
      // ignore
    }
    try {
      stream.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    try {
      void ctx.close();
    } catch {
      // ignore
    }
  };

  const build = () => encodeWav(chunks, ctx.sampleRate);

  const finish = (): Blob | null => {
    if (finished) return null;
    finished = true;
    const blob = build();
    cleanup();
    resolveStop?.(blob);
    return blob;
  };

  processor.onaudioprocess = (e: AudioProcessingEvent) => {
    if (finished) return;
    const data = e.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(data));
    if (!opts.autoStop) return;
    let sum = 0;
    for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    const now = Date.now();
    if (rms > 0.012) {
      speechHeard = true;
      lastVoiceAt = now;
    }
    const silentFor = now - lastVoiceAt;
    if ((speechHeard && silentFor > silenceMs) || now - startedAt > maxMs) {
      const blob = finish();
      if (blob) opts.onAutoStop?.(blob);
    }
  };

  source.connect(processor);
  processor.connect(mute);
  mute.connect(ctx.destination);
  try {
    await ctx.resume();
  } catch {
    // ignore
  }

  return {
    stop: () =>
      new Promise<Blob>((resolve) => {
        if (finished) {
          resolve(build());
          return;
        }
        resolveStop = resolve;
        finish();
      }),
    cancel: () => {
      if (finished) return;
      finished = true;
      cleanup();
      resolveStop?.(build());
    }
  };
}

/**
 * Live microphone loudness meter (0..1) for the voice orb. Opens its own
 * audio stream and polls an AnalyserNode; silently no-ops if the mic fails —
 * returns a stop function immediately.
 */
export function startMicLevel(onLevel: (level: number) => void): () => void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return () => {};
  if (!navigator.mediaDevices?.getUserMedia) return () => {};
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return () => {};

  let stopped = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let raf = 0;
  let level = 0;
  let gate = 0.008;
  let peak = 0.06;

  const cleanup = () => {
    stopped = true;
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    try {
      stream?.getTracks().forEach((t) => t.stop());
    } catch {
      // ignore
    }
    try {
      void ctx?.close();
    } catch {
      // ignore
    }
    stream = null;
    ctx = null;
  };

  void (async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      if (stopped) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = s;
      const c = new Ctor();
      ctx = c;
      try {
        await c.resume();
      } catch {
        // ignore
      }
      const source = c.createMediaStreamSource(s);
      const analyser = c.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.4;
      source.connect(analyser);
      const floatBuf = new Float32Array(analyser.fftSize);
      const byteBuf = new Uint8Array(analyser.fftSize);
      const useFloat = typeof analyser.getFloatTimeDomainData === "function";

      const tick = () => {
        if (stopped) return;
        // Browsers can suspend a context created before any user gesture — keep waking it.
        if (c.state === "suspended") void c.resume().catch(() => {});
        let sum = 0;
        if (useFloat) {
          analyser.getFloatTimeDomainData(floatBuf);
          for (let i = 0; i < floatBuf.length; i++) sum += floatBuf[i] * floatBuf[i];
          sum /= floatBuf.length;
        } else {
          analyser.getByteTimeDomainData(byteBuf);
          for (let i = 0; i < byteBuf.length; i++) {
            const v = (byteBuf[i] - 128) / 128;
            sum += v * v;
          }
          sum /= byteBuf.length;
        }
        const rms = Math.sqrt(sum);
        // Adaptive noise floor: tracks the quiet room so silence reads as zero.
        gate += rms < gate ? (rms - gate) * 0.05 : (rms - gate) * 0.0008;
        gate = Math.max(0.004, Math.min(0.06, gate));
        // Auto-range against recent loudest speech so quiet mics still fill the orb.
        peak = Math.max(rms, peak * 0.995);
        const span = Math.max(0.035, peak - gate);
        const raw = Math.max(0, Math.min(1, (rms - gate) / span));
        const shaped = Math.pow(raw, 0.7);
        // Fast attack, gentle release — jumps when you speak, settles when you stop.
        const k = shaped > level ? 0.55 : 0.12;
        level += (shaped - level) * k;
        if (level < 0.002) level = 0;
        onLevel(level);
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    } catch {
      // Mic unavailable — leave the orb to its built-in rhythm.
      cleanup();
    }
  })();

  return cleanup;
}

/** Send recorded audio to the local transcription endpoint. */
export async function transcribeAudio(blob: Blob): Promise<{ text?: string; error?: string }> {
  const fd = new FormData();
  fd.append("file", blob, "speech.wav");
  try {
    const res = await fetch("/api/stt", { method: "POST", body: fd });
    const json = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
    if (!res.ok) return { error: json.error || `Speech recognition failed (${res.status})` };
    return { text: (json.text || "").trim() };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Speech recognition failed" };
  }
}
