"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { cn } from "@/lib/utils";

export type TextRevealTag = "div" | "p" | "span" | "h1" | "h2" | "h3" | "h4" | "h5" | "h6";

export interface TextReveal3DProps {
  /** The words or lines, placed one after another around the drum. */
  items?: string[];
  /** Element for the screen-reader copy of the text. */
  as?: TextRevealTag;
  /** Height of the pinned stage. The drum radius scales with it. */
  height?: string;
  /** How far the page scrolls while the stage stays pinned and the drum turns. */
  scrollDistance?: string;
  /** Font size. Numbers are pixels. */
  fontSize?: string | number;
  fontWeight?: number;
  letterSpacing?: string;
  /** How much words fade as they turn away from you, 0 (flat) to 1. */
  depth?: number;
  /** Hollow text — outline only. */
  outline?: boolean;
  /** Drum lingers on each word, 0 (even) to 1 (strong clicks). */
  detents?: number;
  /** Height of the top and bottom fade, as a fraction of the stage. */
  fade?: number;
  /** Words near the pointer lift off the drum and ink up. Mouse and pen only. */
  interactive?: boolean;
  /** How far the word under the pointer rises off the drum, in ems. */
  lift?: number;
  /** CSS perspective in pixels. Lower values curve the drum harder. */
  perspective?: number;
  /** Drum radius as a fraction of the stage height. */
  radiusOffset?: number;
  /** Angle between items in degrees. Leave out to space words by line height. */
  gap?: number;
  /** Drum rotation in degrees when the pin starts. */
  startRotation?: number;
  /** Drum rotation in degrees when the pin ends. */
  endRotation?: number;
  /** Seconds the drum takes to catch up with the scroll position. 0 = exact. */
  scrubSmoothing?: number;
  /** Drive the drum yourself with 0..1 instead of the scroll position. */
  progress?: number;
  /** Classes for the pinned stage. */
  className?: string;
  /** Classes for every word, e.g. a font family or colour. */
  textClassName?: string;
  /** Inline styles for the pinned stage. */
  style?: CSSProperties;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function cssSize(value: string | number | undefined, fallback: string): string {
  if (typeof value === "number") return `${value}px`;
  return value && value.trim() ? value : fallback;
}

export default function TextReveal3D({
  items = ["Scroll", "To", "Reveal", "3D", "Text"],
  as = "p",
  height = "100vh",
  scrollDistance = "300vh",
  fontSize = "clamp(3rem, 9vw, 7rem)",
  fontWeight = 900,
  letterSpacing = "-0.01em",
  depth = 0.55,
  outline = false,
  detents = 0.35,
  fade = 0.2,
  interactive = true,
  lift = 0.2,
  perspective = 1000,
  radiusOffset = 0.4,
  gap,
  startRotation = -60,
  endRotation,
  scrubSmoothing = 1,
  progress,
  className,
  textClassName,
  style
}: TextReveal3DProps) {
  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const wordRefs = useRef<(HTMLSpanElement | null)[]>([]);
  const [reduced, setReduced] = useState(false);

  const resolvedFontSize = cssSize(fontSize, "clamp(3rem, 9vw, 7rem)");
  const words = useMemo(
    () => (Array.isArray(items) ? items.filter((item) => typeof item === "string" && item.length > 0) : []),
    [items]
  );
  const wordsKey = words.join("\u241f");
  const Tag = as;

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  useEffect(() => {
    if (reduced) return;
    const wrapper = wrapperRef.current;
    const stage = stageRef.current;
    if (!wrapper || !stage) return;
    const els = wordRefs.current.slice(0, words.length);
    if (els.length === 0 || els.some((el) => !el)) return;

    let raf = 0;
    let lastTime = 0;
    let inView = true;
    let display = 0;
    let target = 0;
    let primed = false;

    const metrics = {
      stageHeight: 1,
      radius: 1,
      gapDeg: 12,
      fontSizePx: 64,
      endRot: startRotation
    };

    const pointer = { active: false, angle: 0 };
    const lifts = new Array<number>(words.length).fill(0);

    const measure = () => {
      const stageHeight = stage.offsetHeight || 1;
      const fontSizePx = parseFloat(getComputedStyle(els[0] as HTMLElement).fontSize) || 64;
      const radius = Math.max(1, stageHeight * radiusOffset);
      const lineHeightPx = fontSizePx * 1.12;
      const gapDeg =
        typeof gap === "number" && Number.isFinite(gap) && gap > 0
          ? gap
          : (lineHeightPx / radius) * (180 / Math.PI);
      const lastIndex = Math.max(0, words.length - 1);
      const endRot =
        typeof endRotation === "number"
          ? endRotation
          : startRotation + lastIndex * gapDeg + gapDeg * 0.85;
      metrics.stageHeight = stageHeight;
      metrics.radius = radius;
      metrics.gapDeg = gapDeg;
      metrics.fontSizePx = fontSizePx;
      metrics.endRot = endRot;
    };

    const readProgress = () => {
      if (typeof progress === "number") return clamp(progress, 0, 1);
      const rect = wrapper.getBoundingClientRect();
      const travel = Math.max(1, wrapper.offsetHeight - stage.offsetHeight);
      return clamp(-rect.top / travel, 0, 1);
    };

    const applyDetents = (p: number) => {
      const total = (metrics.endRot - startRotation) / metrics.gapDeg;
      const u = p * total;
      const segment = Math.floor(u);
      const f = u - segment;
      const k = clamp(detents, 0, 1) * 0.12;
      return segment + (f - k * Math.sin(2 * Math.PI * f));
    };

    const draw = (value: number) => {
      const gapDeg = metrics.gapDeg;
      const radius = metrics.radius;
      const rot = startRotation + applyDetents(value) * gapDeg;

      let hoverIndex = -1;
      if (interactive && pointer.active) {
        let best = Infinity;
        for (let i = 0; i < words.length; i++) {
          const theta = rot - i * gapDeg;
          const diff = Math.abs(theta - pointer.angle);
          if (diff < best) {
            best = diff;
            hoverIndex = diff < gapDeg * 0.6 ? i : -1;
          }
        }
      }

      const liftPx = clamp(lift, 0, 2) * metrics.fontSizePx;
      const inkDepth = clamp(depth, 0, 1);
      let lifting = false;

      for (let i = 0; i < words.length; i++) {
        const el = els[i] as HTMLSpanElement;
        const theta = rot - i * gapDeg;
        const rad = (theta * Math.PI) / 180;
        const front = Math.max(0, Math.cos(rad));
        const visible = front > 0.001 && Math.abs(theta) < 130;
        const opacity = visible ? clamp(front * (1 - inkDepth * (1 - front)), 0, 1) : 0;

        const targetLift = interactive && hoverIndex === i ? liftPx : 0;
        const nextLift = lifts[i] + (targetLift - lifts[i]) * 0.22;
        if (Math.abs(targetLift - nextLift) > 0.25) lifting = true;
        lifts[i] = nextLift;

        el.style.opacity = opacity.toFixed(3);
        el.style.transform = `translate3d(0, -50%, 0) rotateX(${theta.toFixed(3)}deg) translateZ(${radius.toFixed(2)}px) translateY(${(-nextLift).toFixed(2)}px)`;
        // Glow scales with the type size so big display words bloom properly.
        el.style.textShadow = outline
          ? "none"
          : `0 0 ${(metrics.fontSizePx * (0.2 + 0.55 * front) + nextLift * 0.3).toFixed(1)}px rgb(var(--violet-400) / ${(0.5 * front).toFixed(3)})`;
      }

      return lifting;
    };

    const frame = (now: number) => {
      raf = 0;
      if (!inView) return;
      const dt = lastTime ? clamp((now - lastTime) / 1000, 0, 0.05) : 0.016;
      lastTime = now;

      target = readProgress();
      if (typeof progress === "number" || scrubSmoothing <= 0) {
        display = target;
      } else {
        const k = 1 - Math.exp(-dt * (5 / Math.max(0.05, scrubSmoothing)));
        display += (target - display) * k;
      }
      if (!primed) {
        display = target;
        primed = true;
      }

      const lifting = draw(display);
      const settled = typeof progress === "number" || scrubSmoothing <= 0 ? true : Math.abs(target - display) < 0.0002;
      if (!settled || lifting) raf = requestAnimationFrame(frame);
      else lastTime = 0;
    };

    const request = () => {
      if (raf || !inView) return;
      raf = requestAnimationFrame(frame);
    };

    const onPointerMove = (ev: PointerEvent) => {
      if (!interactive) return;
      if (ev.pointerType !== "mouse" && ev.pointerType !== "pen") return;
      const rect = stage.getBoundingClientRect();
      const dy = ev.clientY - (rect.top + rect.height / 2);
      pointer.angle = clamp((-dy / metrics.radius) * (180 / Math.PI), -90, 90);
      pointer.active = true;
      request();
    };

    const onPointerLeave = () => {
      pointer.active = false;
      request();
    };

    const onScroll = () => request();
    const onResize = () => {
      measure();
      request();
    };

    // The page may scroll on window (marketing site) or inside an app pane
    // (`<main class="overflow-y-auto">`) — listen to whichever actually scrolls.
    const findScrollParent = (el: HTMLElement | null): HTMLElement | Window => {
      let node = el?.parentElement ?? null;
      while (node && node !== document.body && node !== document.documentElement) {
        const overflowY = getComputedStyle(node).overflowY;
        if (overflowY === "auto" || overflowY === "scroll" || overflowY === "overlay") return node;
        node = node.parentElement;
      }
      return window;
    };
    const scrollTarget: EventTarget = findScrollParent(wrapper);

    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(stage);
    resizeObserver.observe(wrapper);

    const intersection = new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
      if (inView) request();
    });
    intersection.observe(wrapper);

    scrollTarget.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onResize);
    stage.addEventListener("pointermove", onPointerMove, { passive: true });
    stage.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onScroll);

    measure();
    request();

    return () => {
      cancelAnimationFrame(raf);
      raf = 0;
      resizeObserver.disconnect();
      intersection.disconnect();
      scrollTarget.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      stage.removeEventListener("pointermove", onPointerMove);
      stage.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    reduced,
    wordsKey,
    height,
    scrollDistance,
    resolvedFontSize,
    fontWeight,
    letterSpacing,
    depth,
    outline,
    detents,
    fade,
    interactive,
    lift,
    perspective,
    radiusOffset,
    gap,
    startRotation,
    endRotation,
    scrubSmoothing,
    progress
  ]);

  if (reduced) {
    // Static fallback for reduced motion: still fills the stage and keeps the
    // big type, capped by viewport height so every line fits without scrolling.
    const fallbackSize =
      words.length > 0 ? `min(${resolvedFontSize}, ${(62 / words.length).toFixed(2)}vh)` : resolvedFontSize;
    return (
      <div
        className={cn("relative flex flex-col items-center justify-center gap-1 overflow-hidden py-6 text-center", className)}
        style={{ minHeight: height, ...style }}
      >
        <Tag className="sr-only">{words.join(" ")}</Tag>
        <span className="pointer-events-none absolute" aria-hidden="true">
          {/* Ambient accent bloom behind the stack */}
          <span className="block h-[36vh] w-[82vw] max-w-3xl rounded-full bg-violet-600/20 blur-[110px]" />
        </span>
        {words.map((word, i) => (
          <span
            key={`${word}-${i}`}
            aria-hidden="true"
            className={cn("relative font-display text-fg", textClassName)}
            style={{
              fontSize: fallbackSize,
              fontWeight,
              letterSpacing,
              lineHeight: 1.05,
              textShadow: outline ? "none" : "0 0 0.35em rgb(var(--violet-400) / 0.45)",
              ...(outline ? { color: "transparent", WebkitTextStroke: "1.5px rgb(var(--fg))" } : null)
            }}
          >
            {word}
          </span>
        ))}
      </div>
    );
  }

  const fadePct = clamp(fade, 0, 0.5) * 100;
  const maskImage = `linear-gradient(to bottom, transparent 0%, #000 ${fadePct}%, #000 ${100 - fadePct}%, transparent 100%)`;

  return (
    <div ref={wrapperRef} className="relative" style={{ height: scrollDistance }}>
      <Tag className="sr-only">{words.join(" ")}</Tag>
      <div
        ref={stageRef}
        className={cn("sticky top-0 flex items-center justify-center overflow-hidden", className)}
        style={{
          height,
          perspective: `${perspective}px`,
          WebkitMaskImage: maskImage,
          maskImage,
          ...style
        }}
      >
        <div className="pointer-events-none absolute inset-0" style={{ transformStyle: "preserve-3d" }}>
          {words.map((word, i) => (
            <span
              key={`${word}-${i}`}
              ref={(node) => {
                wordRefs.current[i] = node;
              }}
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute left-0 right-0 top-1/2 select-none whitespace-nowrap text-center font-display text-fg will-change-transform",
                textClassName
              )}
              style={{
                fontSize: resolvedFontSize,
                fontWeight,
                letterSpacing,
                lineHeight: 1.05,
                opacity: 0,
                backfaceVisibility: "hidden",
                WebkitBackfaceVisibility: "hidden",
                ...(outline
                  ? { color: "transparent", WebkitTextStroke: "1.5px rgb(var(--fg))" }
                  : null)
              }}
            >
              {word}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
