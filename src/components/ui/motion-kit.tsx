"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/utils";

/* 1 ─ Magnetic button: it leans toward the cursor, the label leans further */
export function MagneticButton({
  children,
  className,
  strength = 0.22,
  onClick,
  disabled,
  title,
  ariaLabel,
  type = "button"
}: {
  children: React.ReactNode;
  className?: string;
  strength?: number;
  onClick?: () => void;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
  type?: "button" | "submit";
}) {
  const ref = useRef<HTMLButtonElement>(null);

  const onMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = ref.current;
    if (!el || disabled) return;
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    el.style.transform = `translate(${dx * strength}px, ${dy * strength}px)`;
    const label = el.querySelector<HTMLElement>("[data-magnetic-label]");
    if (label) label.style.transform = `translate(${dx * strength * 1.9}px, ${dy * strength * 1.9}px)`;
  };

  const reset = () => {
    const el = ref.current;
    if (!el) return;
    el.style.transform = "";
    const label = el.querySelector<HTMLElement>("[data-magnetic-label]");
    if (label) label.style.transform = "";
  };

  return (
    <button
      ref={ref}
      type={type}
      onClick={onClick}
      onMouseMove={onMove}
      onMouseLeave={reset}
      onBlur={reset}
      disabled={disabled}
      title={title}
      aria-label={ariaLabel}
      className={cn("magnetic-btn", className)}
    >
      <span data-magnetic-label className="magnetic-label inline-flex items-center gap-2">
        {children}
      </span>
    </button>
  );
}

/* 2 ─ Hold to confirm: knob stretches as it fills, let go early and it drains back */
export function HoldToConfirm({
  children,
  onConfirm,
  holdMs = 1200,
  className,
  disabled
}: {
  children: React.ReactNode;
  onConfirm: () => void;
  holdMs?: number;
  className?: string;
  disabled?: boolean;
}) {
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const raf = useRef<number | null>(null);
  const startAt = useRef<number>(0);
  const fired = useRef(false);

  const stop = useCallback((complete: boolean) => {
    if (raf.current != null) cancelAnimationFrame(raf.current);
    raf.current = null;
    setHolding(false);
    if (complete && !fired.current) {
      fired.current = true;
      setProgress(1);
      window.setTimeout(() => {
        onConfirm();
        fired.current = false;
        setProgress(0);
      }, 120);
    } else {
      setProgress(0);
    }
  }, [onConfirm]);

  const tick = useCallback(() => {
    const elapsed = performance.now() - startAt.current;
    const p = Math.min(1, elapsed / holdMs);
    setProgress(p);
    if (p >= 1) {
      stop(true);
      return;
    }
    raf.current = requestAnimationFrame(tick);
  }, [holdMs, stop]);

  const start = () => {
    if (disabled || holding) return;
    fired.current = false;
    startAt.current = performance.now();
    setHolding(true);
    setProgress(0);
    raf.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, []);

  return (
    <button
      type="button"
      disabled={disabled}
      onPointerDown={start}
      onPointerUp={() => stop(false)}
      onPointerLeave={() => stop(false)}
      onPointerCancel={() => stop(false)}
      onKeyDown={(e) => {
        if (e.key === " " || e.key === "Enter") {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === " " || e.key === "Enter") stop(false);
      }}
      className={cn("hold-confirm", holding && "is-holding", className)}
      style={{ ["--hold" as string]: progress.toFixed(3) }}
      aria-label="Hold to confirm"
    >
      <span className="hold-fill" aria-hidden />
      <span
        className="hold-knob"
        aria-hidden
        style={{ transform: `scaleX(${1 + progress * 0.9}) scaleY(${1 - progress * 0.18})` }}
      />
      <span className="relative z-10 inline-flex items-center gap-2">
        {holding ? (progress >= 1 ? "Confirmed" : `Keep holding… ${Math.round(progress * 100)}%`) : children}
      </span>
    </button>
  );
}

/* 3 ─ Tab pill glide: front edge leads, back edge catches up */
export function TabPill<T extends string>({
  tabs,
  value,
  onChange,
  className,
  pillClassName,
  itemClassName,
  activeClassName
}: {
  tabs: { id: T; label: React.ReactNode }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  pillClassName?: string;
  itemClassName?: string;
  activeClassName?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const measure = useCallback(() => {
    const wrap = wrapRef.current;
    const el = btnRefs.current[value];
    if (!wrap || !el) return;
    const wr = wrap.getBoundingClientRect();
    const er = el.getBoundingClientRect();
    // Measure the real button rect so the selected fill covers the whole tab,
    // edge to edge, regardless of wrapper padding or borders.
    setPill({
      left: er.left - wr.left - wrap.clientLeft,
      top: er.top - wr.top - wrap.clientTop,
      width: er.width,
      height: er.height
    });
  }, [value]);

  useEffect(() => {
    measure();
    const ro = new ResizeObserver(measure);
    if (wrapRef.current) ro.observe(wrapRef.current);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [measure, tabs.length]);

  return (
    <div ref={wrapRef} className={cn("relative inline-flex", className)}>
      {pill && (
        <span
          className={cn("tab-pill", pillClassName)}
          aria-hidden
          style={{ left: pill.left, top: pill.top, width: pill.width, height: pill.height }}
        />
      )}
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          ref={(el) => {
            btnRefs.current[t.id] = el;
          }}
          onClick={() => onChange(t.id)}
          className={cn(
            "relative z-10 transition-colors",
            itemClassName,
            value === t.id ? activeClassName ?? "text-violet-100" : "text-muted hover:text-fg"
          )}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/* 4 ─ Origin-aware menu: grows from the button you clicked, not from nowhere */
export function originStyle(anchor: HTMLElement | null): React.CSSProperties {
  if (!anchor || typeof window === "undefined") return {};
  const r = anchor.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  const ox = Math.max(0, Math.min(100, (cx / window.innerWidth) * 100));
  const oy = Math.max(0, Math.min(100, (cy / window.innerHeight) * 100));
  return { transformOrigin: `${ox.toFixed(1)}% ${oy.toFixed(1)}%` };
}

/* 5 ─ Liquid heart: fills like a glass, sloshes, settles */
export function LiquidHeart({
  filled,
  onToggle,
  className,
  title
}: {
  filled: boolean;
  onToggle: () => void;
  className?: string;
  title?: string;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={filled}
      title={title}
      className={cn("liquid-heart", filled && "is-filled", className)}
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
        <path
          className="lh-outline"
          d="M12 21s-7.5-4.6-9.3-9.2C1.2 8.2 3.6 4.9 7.2 4.9c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 6 3.3 4.5 6.9C19.5 16.4 12 21 12 21z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          className="lh-fill"
          d="M12 21s-7.5-4.6-9.3-9.2C1.2 8.2 3.6 4.9 7.2 4.9c2 0 3.7 1.1 4.8 2.7 1.1-1.6 2.8-2.7 4.8-2.7 3.6 0 6 3.3 4.5 6.9C19.5 16.4 12 21 12 21z"
          fill="currentColor"
          stroke="none"
        />
      </svg>
    </button>
  );
}

/* 6 ─ Skeleton handoff: the shimmer itself reveals the content, no hard swap */
export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton-shimmer rounded-lg bg-ink-800/80", className)} aria-hidden />;
}

export function SkeletonReveal({
  loading,
  skeleton,
  children
}: {
  loading: boolean;
  skeleton: React.ReactNode;
  children: React.ReactNode;
}) {
  if (loading) {
    return (
      <div className="skeleton-wrap relative" aria-busy="true">
        {skeleton}
        <div className="skeleton-sheen" aria-hidden />
      </div>
    );
  }
  return <div className="skeleton-revealed">{children}</div>;
}

/* 7 ─ Button to progress: the button becomes the bar, then turns back */
export function ProgressButton({
  busy,
  children,
  onClick,
  className,
  disabled,
  title,
  ariaLabel
}: {
  busy: boolean;
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  title?: string;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      data-busy={busy}
      title={title}
      aria-label={ariaLabel}
      className={cn("progress-btn", busy && "is-busy", className)}
    >
      {busy && <span className="progress-btn-fill" aria-hidden />}
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}

/* 8 ─ Search expand: the icon unrolls into the field and slides aside */
export function SearchExpand({
  value,
  onChange,
  placeholder = "Search",
  className,
  onEnter
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  className?: string;
  onEnter?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  return (
    <div className={cn("search-expand", open && "is-open", className)}>
      <button
        type="button"
        className="search-expand-btn"
        aria-label="Open search"
        onClick={() => {
          setOpen(true);
          window.setTimeout(() => inputRef.current?.focus(), 30);
        }}
      >
        <Search className="h-3.5 w-3.5" />
      </button>
      <input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") onEnter?.();
          if (e.key === "Escape") {
            onChange("");
            setOpen(false);
          }
        }}
        onBlur={() => {
          if (!value) setOpen(false);
        }}
        placeholder={placeholder}
        className="search-expand-input"
        aria-label={placeholder}
      />
    </div>
  );
}

/* 9 ─ Velocity tilt: the bubble swings with how fast you drag */
export function VelocityTilt({
  children,
  className,
  maxDeg = 9
}: {
  children: React.ReactNode;
  className?: string;
  maxDeg?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<{ x: number; t: number } | null>(null);

  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    const now = performance.now();
    const prev = last.current;
    last.current = { x: e.clientX, t: now };
    if (!prev) return;
    const dt = Math.max(1, now - prev.t);
    const vx = (e.clientX - prev.x) / dt; // px per ms
    const deg = Math.max(-maxDeg, Math.min(maxDeg, vx * maxDeg * 2.2));
    el.style.transform = `rotate(${deg.toFixed(2)}deg)`;
  };

  const reset = () => {
    last.current = null;
    if (ref.current) ref.current.style.transform = "";
  };

  return (
    <div ref={ref} onPointerMove={onMove} onPointerLeave={reset} onPointerUp={reset} className={cn("will-change-transform", className)}>
      {children}
    </div>
  );
}

/* 10 ─ Toggle squash helper class lives in globals.css (.t-squash) */
export const SQUASH_CLASS = "t-squash";

/* 11 ─ Numbers that roll: digits slide to the new value instead of swapping */
export function RollingNumber({ value, className }: { value: number; className?: string }) {
  const str = String(Math.max(0, Math.floor(value)));
  return (
    <span className={cn("roll-num", className)} aria-label={str}>
      {str.split("").map((d, i) => (
        <DigitColumn key={`${d}-${i}`} digit={Number(d)} />
      ))}
    </span>
  );
}

function DigitColumn({ digit }: { digit: number }) {
  const [current, setCurrent] = useState(digit);
  const [from, setFrom] = useState(digit);
  const [sliding, setSliding] = useState(false);

  useEffect(() => {
    if (digit === current) return;
    setFrom(current);
    setCurrent(digit);
    setSliding(false);
    const raf = requestAnimationFrame(() => setSliding(true));
    const t = window.setTimeout(() => setSliding(false), 460);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digit]);

  return (
    <span className="roll-num inline-block">
      <span
        className="roll-num-track"
        style={{ transform: sliding ? "translateY(-1em)" : "translateY(0)" }}
      >
        <span>{sliding ? from : current}</span>
        <span>{sliding ? current : "\u00a0"}</span>
      </span>
    </span>
  );
}

/* 12 ─ Floating label field: placeholder shrinks and slides up into the label */
export function FloatingField({
  id,
  label,
  type = "text",
  value,
  onChange,
  autoComplete,
  required,
  maxLength,
  className,
  error,
  rightSlot,
  inputClassName
}: {
  id: string;
  label: string;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  autoComplete?: string;
  required?: boolean;
  maxLength?: number;
  className?: string;
  error?: boolean;
  rightSlot?: React.ReactNode;
  inputClassName?: string;
}) {
  return (
    <div className={cn("float-field", className)}>
      <input
        id={id}
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={label}
        autoComplete={autoComplete}
        required={required}
        maxLength={maxLength}
        aria-invalid={error || undefined}
        className={cn("field", error && "shake-x shake-red", rightSlot ? "pr-11" : "", inputClassName)}
      />
      <label htmlFor={id}>{label}</label>
      {rightSlot && (
        <span className="absolute right-3 top-1/2 z-10 -translate-y-1/2">{rightSlot}</span>
      )}
    </div>
  );
}

/* 13 ─ Shake wrapper: re-runs the shake every time `trigger` increments */
export function ShakeOnError({
  trigger,
  children,
  className
}: {
  trigger: number;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div key={trigger} className={cn(trigger > 0 && "shake-x", className)}>
      {children}
    </div>
  );
}

/* 14 ─ Mic button that stretches into a sound wave while recording */
export function SoundWave() {
  return (
    <span className="mic-wave" aria-hidden>
      <span />
      <span />
      <span />
      <span />
    </span>
  );
}

/* 15 ─ Scroll hook for the navbar → pill transition */
export function useScrolled(threshold = 24): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > threshold);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [threshold]);
  return scrolled;
}
