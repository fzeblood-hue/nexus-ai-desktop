import { getUiPrefs } from "@/lib/ui-prefs";

export type SoundKind = "send" | "done" | "error" | "click";

/** Soft WebAudio UI blips — no assets required. Respects the Sounds setting. */
export function playSound(kind: SoundKind): void {
  if (typeof window === "undefined") return;
  const prefs = getUiPrefs();
  if (!prefs.soundsEnabled || prefs.soundVolume <= 0) return;
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    const now = ctx.currentTime;
    const notes: Record<SoundKind, [number, number]> = {
      send: [620, 0.07],
      done: [880, 0.09],
      error: [220, 0.14],
      click: [440, 0.04]
    };
    const [freq, dur] = notes[kind];
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, now);
    if (kind === "done") osc.frequency.exponentialRampToValueAtTime(freq * 1.25, now + dur);
    if (kind === "error") osc.frequency.exponentialRampToValueAtTime(freq * 0.7, now + dur);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.18 * prefs.soundVolume, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
    osc.onended = () => void ctx.close().catch(() => {});
  } catch {
    // audio unavailable — silently ignore
  }
}
